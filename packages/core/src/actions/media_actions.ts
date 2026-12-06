import { Actions, type MediaFileResponse, type MediaSeriesResponse, type MediaResponse, type MediaGroupResponse, type CreateEditor, type UpdateEditor } from '~/actions/lib/base.ts'
import { type inputs, parsers } from '~/inputs/mod.ts'
import type * as result_types from '~/models/lib/result_types.ts'
import { errors } from "~/mod.ts";
import { FileProcessor } from '~/lib/file_processor.ts'


/**
  * Actions associated with media references.
  */
class MediaActions extends Actions {

  create = async (filepath: string, media_info?: inputs.MediaInfo, tags?: inputs.Tag[], editing?: CreateEditor): Promise<MediaFileResponse> => {
    return await this.media_create(filepath, media_info, tags, editing)
  }

  update = (media_reference_id: number, media_info?: inputs.MediaInfo, tags?: inputs.MediaReferenceUpdateTags, editing?: UpdateEditor) => {
    return this.media_update(media_reference_id, media_info, tags, editing)
  }

  /**
    * Create media, or update it if a media file with the same checksum already exists. The `editing.overwrite` option only applies to the update.
    */
  upsert = async (filepath: string, media_info?: inputs.MediaInfo, tags?: inputs.MediaReferenceUpdateTags, editing?: UpdateEditor): Promise<MediaFileResponse> => {
    try {
      const create_editing = editing?.editor === undefined ? undefined : {editor: editing.editor}
      return await this.media_create(filepath, media_info, tags, create_editing)
    } catch (e) {
      if (e instanceof errors.MediaAlreadyExistsError) {
        const media_file = this.models.MediaFile.select_one({checksum: e.checksum}, {or_raise: true})
        return this.update(media_file.media_reference_id, media_info, tags, editing)
      }
      throw e
    }
  }

  /**
   * Delete a single media file (and all of its associated records) from the database.
   * Thumbnails generated for the media file are removed from disk as well. The original media file is left untouched.
   */
  delete = async (params: inputs.MediaReferenceGet) => {
    const parsed = parsers.MediaReferenceGet.parse(params)
    const transaction = this.ctx.db.transaction_async(async () => {
      const result = this.media_get({...parsed, thumbnail_limit: 0})
      if (result.media_type !== 'media_file') {
        throw new errors.BadInputError(`media reference ${result.media_reference.id} is a media series. Deleting media series is not supported yet.`)
      }
      const media_reference_id = result.media_reference.id
      // every table with a foreign key to media_reference or media_file must be cleared before deleting the parent rows
      this.models.MediaReferenceTag.delete({media_reference_id}, {expected_deletes: result.tags.length})
      this.models.MediaKeypoint.delete({media_reference_id})
      this.models.MediaSeriesItem.delete({media_reference_id})
      this.models.View.delete({media_reference_id})
      this.models.EditLog.delete({media_reference_id}, {expected_deletes: result.edit_log?.length ?? 0})
      this.models.MediaThumbnail.delete({media_file_id: result.media_file.id}, {expected_deletes: result.thumbnails.total})
      this.models.MediaFile.delete({id: result.media_file.id}, {expected_deletes: 1})
      this.models.MediaReference.delete({id: media_reference_id}, {expected_deletes: 1})
      if (this.ctx.config.tags.auto_cleanup) {
        this.models.Tag.delete_unreferenced()
      }
      return result
    })

    try {
      const result = await transaction()

      // thumbnails are only removed once the database transaction has committed, so an aborted delete leaves them intact
      try {
        await Deno.remove(result.media_file.thumbnail_directory_path, {recursive: true})
      } catch (e) {
        if (e instanceof Deno.errors.NotFound) {
          this.ctx.logger.warn(`Thumbnail directory ${result.media_file.thumbnail_directory_path} was already missing`)
        } else {
          throw e
        }
      }
      this.ctx.logger.info(`Removed ${result.media_file.filepath} media with media reference id ${result.media_reference.id}`)
      return result
    } catch (e) {
      this.ctx.logger.error(`Error "${e}" during media delete for ${JSON.stringify(params)}, delete aborted.`)
      throw e
    }
  }

  search = (params?: inputs.PaginatedSearch): result_types.PaginatedResult<MediaResponse> => {
    const parsed = parsers.PaginatedSearch.parse(params ?? {})
    const { query } = parsed

    const tag_ids: number[] | undefined = query.tags
      ?.map(tag => this.models.Tag.select_one({name: tag.name, group: tag.group }, {or_raise: true}).id)
      .filter((tag): tag is number => tag !== undefined)

    let keypoint_tag_id: number | undefined
    if (query.keypoint) {
      keypoint_tag_id = this.models.Tag.select_one({name: query.keypoint.name, group: query.keypoint.group}, {or_raise: true}).id
    }

    let series_id: number | undefined
    if (query.series_id) {
      // ensure that a series id actually exists and is a series id
      this.models.MediaReference.select_one_media_series({id: query.series_id})
      series_id = query.series_id
    }

    const records = this.models.MediaReference.select_many({
      id: query.media_reference_id,
      series: query.series,
      series_id,
      tag_ids,
      keypoint_tag_id,
      cursor: parsed.cursor,
      limit: parsed.limit,
      sort_by: parsed.sort_by,
      animated: parsed.query.animated,
      media_type: parsed.query.media_type,
      order: parsed.order,
      stars: query.stars,
      stars_equality: query.stars_equality,
      duration_min: query.duration?.min?.seconds,
      duration_max: query.duration?.max?.seconds,
      unread: query.unread,
      filepath: query.filepath,
    })

    const results = this.#map_media_records_to_media_responses(records, parsed.thumbnail_limit, keypoint_tag_id)

    return {
      total: records.total,
      cursor: records.cursor,
      results: results,
    }
  }

  #map_media_records_to_media_responses(records: ReturnType<Actions['models']['MediaReference']['select_many']>, thumbnail_limit: number, keypoint_tag_id: number | undefined): MediaResponse[] {
    const results: (MediaFileResponse | MediaSeriesResponse)[] =  records.results.map(row => {
      const tags = this.models.Tag.select_all({media_reference_id: row.id})

      if (row.media_series_reference) {
        const thumbnails = this.models.MediaThumbnail.select_many({series_id: row.id, limit: thumbnail_limit})
        return {
          media_type: 'media_series',
          media_reference: row,
          tags,
          thumbnails,
        }
      } else {
        const media_file = this.models.MediaFile.select_one({media_reference_id: row.id}, {or_raise: true})

        let thumbnail_timestamp_threshold: number | undefined
        if (keypoint_tag_id) {
          thumbnail_timestamp_threshold = this.models.MediaKeypoint.select_one({tag_id: keypoint_tag_id, media_reference_id: row.id}, {or_raise: true}).media_timestamp
        } else if (media_file.animated && thumbnail_limit === 1) {
          thumbnail_timestamp_threshold = media_file.duration * (this.ctx.config.thumbnails.preview_duration_threshold / 100)
        }

        const thumbnails = this.models.MediaThumbnail.select_many({media_file_id: media_file.id, limit: thumbnail_limit, timestamp_threshold: thumbnail_timestamp_threshold})
        return {
          media_type: 'media_file',
          media_reference: row,
          media_file,
          tags,
          thumbnails,
        }
      }
    })
    return results
  }

  group = (params: inputs.PaginatedSearchGroupBy): result_types.PaginatedResult<MediaGroupResponse> => {
    const parsed = parsers.PaginatedSearchGroupBy.parse(params ?? {})
    const { query } = parsed

    const tag_ids: number[] | undefined = query.tags
      ?.map(tag => this.models.Tag.select_one({name: tag.name, group: tag.group }, {or_raise: true}).id)
      .filter((tag): tag is number => tag !== undefined)

    let keypoint_tag_id: number | undefined
    if (query.keypoint) {
      keypoint_tag_id = this.models.Tag.select_one({name: query.keypoint.name, group: query.keypoint.group}, {or_raise: true}).id
    }

    let series_id: number | undefined
    if (query.series_id) {
      // ensure that a series id actually exists and is a series id
      this.models.MediaReference.select_one_media_series({id: query.series_id})
      series_id = query.series_id
    }

    const tag_group = this.models.TagGroup.select_one({name: parsed.group_by.tag_group}, {or_raise: true})
    const group_by = { tag_group_id: tag_group.id }
    const records = this.models.MediaReference.select_many_group_by_tags({
      id: query.media_reference_id,
      series_id,
      series: query.series,
      tag_ids,
      keypoint_tag_id,
      cursor: parsed.cursor,
      limit: parsed.limit,
      sort_by: parsed.sort_by,
      animated: parsed.query.animated,
      media_type: parsed.query.media_type,
      group_by,
      order: parsed.order,
      stars: query.stars,
      stars_equality: query.stars_equality,
      duration_min: query.duration?.min?.seconds,
      duration_max: query.duration?.max?.seconds,
      unread: query.unread,
      filepath: query.filepath,
    })

    const results = records.results.map(record => {
      const merged_tag_ids: number[] = []
      const grouped_tag_id = this.models.Tag.select_one({name: record.group_value, group: parsed.group_by.tag_group}, {or_raise: true}).id
      if (tag_ids) {
        merged_tag_ids.push(...tag_ids)
      }
      merged_tag_ids.push(grouped_tag_id)

      let media: MediaResponse[] | undefined
      if (parsed.grouped_media.limit) {
        const records = this.models.MediaReference.select_many({
          id: query.media_reference_id,
          series: query.series,
          series_id,
          tag_ids: merged_tag_ids,
          keypoint_tag_id,
          cursor: undefined,
          limit: parsed.grouped_media.limit,
          sort_by: parsed.grouped_media.sort_by,
          animated: parsed.query.animated,
          media_type: parsed.query.media_type,
          order: parsed.grouped_media.order,
          stars: query.stars,
          stars_equality: query.stars_equality,
          duration_min: query.duration?.min?.seconds,
          duration_max: query.duration?.max?.seconds,
          unread: query.unread,
          filepath: query.filepath,
        })
        media = this.#map_media_records_to_media_responses(records, parsed.thumbnail_limit, keypoint_tag_id)
      }

      const { group_value, count_value, ...fields } = record
      return {
        media_type: 'grouped' as const,
        group: {
          value: group_value,
          count: count_value,
          ...fields,
          media,
        },
      }
    })

    return {
      total: records.total,
      cursor: records.cursor,
      results,
    }
  }

  /**
    * Get a single media reference by id or filepath
    */
  get = (params: inputs.MediaReferenceGet): MediaResponse => {
    const parsed = parsers.MediaReferenceGet.parse(params)
    return this.media_get({
      media_reference_id: parsed.media_reference_id,
      filepath: parsed.filepath,
      thumbnail_limit: -1,
    })
  }

  thumbnail = (params: inputs.MediaThumbnailGet): result_types.MediaThumbnail => {
    const parsed = parsers.MediaThumbnailGet.parse(params)
    const thumbnail = this.models.MediaThumbnail.select_one({
      thumbnail_id: parsed.thumbnail_id
    }, { or_raise: true })

    return thumbnail
  }

  /**
   * Regenerate thumbnails for media files matching the given search query.
   * If a file's checksum has changed since it was originally ingested, an error is thrown.
   * Media series in the search results are skipped with a warning log.
   */
  reload = async (params?: inputs.PaginatedSearch): Promise<void> => {
    const search_results = this.search(params)

    for (const result of search_results.results) {
      if (result.media_type === 'media_series') {
        this.ctx.logger.warn(`Skipping media series '${result.media_reference.media_series_name}' (id: ${result.media_reference.id}) during reload`)
        continue
      }

      const { media_file } = result
      const file_processor = new FileProcessor(this.ctx, media_file.filepath)
      const checksum = await file_processor.get_checksum()

      if (checksum !== media_file.checksum) {
        throw new errors.ChecksumMismatchError(media_file.filepath, media_file.checksum, checksum)
      }

      const media_file_info = await file_processor.get_info()
      const thumbnails = await file_processor.create_thumbnails(media_file_info, checksum)

      const transaction = this.ctx.db.transaction_async(async () => {
        this.models.MediaThumbnail.delete({media_file_id: media_file.id})

        try {
          await Deno.remove(media_file.thumbnail_directory_path, {recursive: true})
        } catch (e) {
          if (!(e instanceof Deno.errors.NotFound)) {
            throw e
          }
        }

        await this.attach_thumbnails(thumbnails, media_file.id)
      })

      await transaction()

      this.ctx.logger.info(`Reloaded ${media_file.filepath}`)
    }
  }
}


export { MediaActions }
