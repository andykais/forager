import { test } from 'forager-test'
import * as fs from '@std/fs'
import * as path from '@std/path'
import { Forager, MediaFileResponse, errors } from '~/mod.ts'


/* A note about future test suite improvements:
 * currently tests have one setup that is shared amongst subtests.
 * It may be smarter to move this setup to a "before" step for each subtest.
 * An Alternative if we dont like "before" steps, we can move all this initialization to helper functions.
 * This second approach lends itself well to a class structure. Im not sure what that would look like though

 ` ````````````````````````````````````````````````````````````````````````````````````````````````````````````````
 `  class MediaActionTests(TestSuite) {
 `
 `    test_setup() {
 `      const database_path = ctx.create_fixture_path('forager.db')
 `      const thumbnail_folder = ctx.create_fixture_path('thumbnails')
 `      const forager = new Forager({ database_path, thumbnail_folder })
 `      forager.init()
 `      // do the rest of your setup...
 `    }
 `
 `    /* we could let the method name prefix determine what a test is like python's unittest
 `
 `     ` ````````````````````````````````````````````````````````````````````````````````````````````````````````````````
 `     `  tests = {
 `     `    'search sort order': () => {
 `     `      ctx.assert.search_result(forager.media.search({sort_by: 'created_at'}), {
 `     `        results: [
 `     `          {media_reference: {id: media_doodle.media_reference.id}},
 `     `          {media_reference: {id: media_cartoon.media_reference.id}},
 `     `          {media_reference: {id: media_generated_art.media_reference.id}},
 `     `        ]
 `     `      })
 `     `    }
 `     `  }
 `     `
 `     ` ````````````````````````````````````````````````````````````````````````````````````````````````````````````````
 `
 `     * we could use a decorator to register tests
 `
 `
 `     ` ````````````````````````````````````````````````````````````````````````````````````````````````````````````````
 `     `  @test()
 `     `  test_sort_order() {
 `     `    ctx.assert.search_result(forager.media.search({sort_by: 'created_at'}), {
 `     `      results: [
 `     `        {media_reference: {id: media_doodle.media_reference.id}},
 `     `        {media_reference: {id: media_cartoon.media_reference.id}},
 `     `        {media_reference: {id: media_generated_art.media_reference.id}},
 `     `      ]
 `     `    })
 `     `  }
 `     `
 `     ` ````````````````````````````````````````````````````````````````````````````````````````````````````````````````
 `     * ONLY issue with nested code blocks is that you cant close the inner comment block and have valid js syntax
 `
 `  }
 `
 ` ````````````````````````````````````````````````````````````````````````````````````````````````````````````````
 */
test('media actions', async (ctx) => {
  const forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_info = { title: 'Generated Art', stars: 2 }
  const tags = [
    // this one should transform capitals and spaces for us
    { group: '', name: 'Procedural Generation' },
    // this one is here so we can ensure different tags can exist for the same tag group id
    { group: '', name: 'generated' },
    // this is a different tag group
    { group: 'colors', name: 'black' },
    // this is a shorthand tag declaration
    'wallpaper',
  ]
  const media_generated_art = await forager.media.create(ctx.resources.media_files['koch.tif'], media_info, tags)
  // silly checks, SQLITE will always make the first row id `1`. This is just a simple smoke test that we actually wrote something to the db
  ctx.assert.equals(media_generated_art.media_file.id, 1)
  ctx.assert.equals(media_generated_art.media_reference.id, 1)
  ctx.assert.equals(media_generated_art.media_file.filepath, ctx.resources.media_files["koch.tif"])
  // TODO add 'group' back into tags results
  /*
  ctx.assert.list_partial(media_generated_art.tags, [
    {name: 'black', group: 'colors'},
    {name: 'generated', group: ''},
    {name: 'procedural_generation', group: ''},
    {name: 'wallpaper', group: ''},
  ], (a, b) => a.name.localeCompare(b.name))
  */

  let media_cartoon = await forager.media.create(ctx.resources.media_files["ed-edd-eddy.png"], {title: 'Ed Edd Eddy Screengrab'}, ['cartoon', 'wallpaper'])
  ctx.assert.equals(media_cartoon.media_file.filepath, ctx.resources.media_files["ed-edd-eddy.png"])
  // TODO same here, missing 'group' join
  /*
  ctx.assert.list_partial(media_cartoon.tags, [
    {name: 'cartoon', group: ''},
    {name: 'wallpaper', group: ''},
  ])
  */
  let media_doodle = await forager.media.create(ctx.resources.media_files['cat_doodle.jpg'], {title: 'Cat Doodle'}, [])

  await ctx.subtest('thumbnail generation', async () => {
    const checksums = {
      generated_art: 'e00df1e96425e0f231bb0cf065432927933f6f2ffd397119334bd2b0b307923f',
      cartoon: '13df03de07b03af9d01667c8a32ef3779a1f3724817b35ffa34909a5d45dc2c6',
      doodle: 'ee704bb3e4a8ef14bf2825480b4d5e4057be76d4c22386295b7eeaa7278175b2',
    }
    const thumbnails = await Array.fromAsync(fs.walk(forager.config.thumbnails.folder))
    ctx.assert.list_includes([
      forager.config.thumbnails.folder,
      path.join(forager.config.thumbnails.folder, 'e0'),
      path.join(forager.config.thumbnails.folder, 'e0', checksums.generated_art),
      path.join(forager.config.thumbnails.folder, 'e0', checksums.generated_art, '0001.jpg'),
      path.join(forager.config.thumbnails.folder, '13'),
      path.join(forager.config.thumbnails.folder, '13', checksums.cartoon),
      path.join(forager.config.thumbnails.folder, '13', checksums.cartoon, '0001.jpg'),
      path.join(forager.config.thumbnails.folder, 'ee'),
      path.join(forager.config.thumbnails.folder, 'ee', checksums.doodle),
      path.join(forager.config.thumbnails.folder, 'ee', checksums.doodle, '0001.jpg'),
    ], thumbnails.map(entry => entry.path))
  })

  await ctx.subtest('duplicate media creation guards', async () => {
    await ctx.assert.rejects(
      async () => forager.media.create(ctx.resources.media_files['koch.tif']),
      errors.MediaAlreadyExistsError
    )
  })

  await ctx.subtest('default search behavior', () => {
    ctx.assert.search_result(forager.media.search(), {
      total: 3,
      results: [
        {media_reference: {title: 'Cat Doodle'}},
        {media_reference: {title: 'Ed Edd Eddy Screengrab'}},
        {media_reference: {title: 'Generated Art'}},
      ],
    })
  })

  await ctx.subtest('default search arguments', () => {
    ctx.assert.search_result(forager.media.search({cursor: undefined, limit: -1}), {
      total: 3,
      results: [
        {media_reference: {title: 'Cat Doodle'}},
        {media_reference: {title: 'Ed Edd Eddy Screengrab'}},
        {media_reference: {title: 'Generated Art'}},
      ],
    })
  })

  await ctx.subtest('using search for total counts only', () => {
    ctx.assert.search_result(forager.media.search({limit: 0}), {
      total: 3,
      cursor: undefined,
      results: []
    })
  })
  await ctx.subtest('search pagination', () => {
    const media_list_page_1 = forager.media.search({limit: 2})
    ctx.assert.search_result(media_list_page_1, {
      results: [
        {media_reference: {title: 'Cat Doodle'}},
        {media_reference: {title: 'Ed Edd Eddy Screengrab'}},
      ],
      total: 3
    })
    ctx.assert.not_equals(media_list_page_1.cursor, undefined)

    const media_list_page_2 = forager.media.search({cursor: media_list_page_1.cursor, limit: 2})
    ctx.assert.object_match(media_list_page_2, {
      results: [
        {media_reference: {title: 'Generated Art'}},
      ]
    })
  })

  await ctx.subtest('search filters media_reference_id', () => {
    ctx.assert.search_result(forager.media.search({query: {media_reference_id: media_generated_art.media_reference.id}}), {
      total: 1,
      results: [
        {media_reference: {id: media_generated_art.media_reference.id, title: 'Generated Art'}}
      ],
    })

    // assert filepaths
    ctx.assert.search_result(forager.media.search({query: {media_reference_id: media_generated_art.media_reference.id}}), {
      results: [
        {media_file: {filepath: ctx.resources.media_files["koch.tif"]}}
      ]
    })
  })

  await ctx.subtest('search filters tags', () => {
    ctx.assert.search_result(forager.media.search({query: { tags: ['procedural_generation'] }}), {
      total: 1,
      results: [{media_reference: {id: media_generated_art.media_reference.id}}]
    })

    ctx.assert.search_result(forager.media.search({query: { tags: ['wallpaper'] }}), {
      total: 2,
      results: [
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })

    // test using multiple tags in a search
    ctx.assert.search_result(forager.media.search({query: { tags: ['wallpaper', 'colors:black'] }}), {
      total: 1,
      results: [
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })

    // an empty list should act like a noop
    ctx.assert.search_result(forager.media.search({query: { tags: [] }}), {
      total: 3,
      results: [
        {media_reference: {id: media_doodle.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })

    // check that pagination works with tag filters
    const wallpaper_media_page_1 = forager.media.search({query: { tags: ['wallpaper'] }, limit: 1})
    ctx.assert.not_equals(wallpaper_media_page_1.cursor, undefined)
    const wallpaper_media_page_2 = forager.media.search({query: { tags: ['wallpaper'] }, limit: 1, cursor: wallpaper_media_page_1.cursor})
    ctx.assert.not_equals(wallpaper_media_page_2.cursor, undefined)
    const wallpaper_media_page_3 = forager.media.search({query: { tags: ['wallpaper'] }, limit: 1, cursor: wallpaper_media_page_2.cursor})
    ctx.assert.search_result(wallpaper_media_page_1, {
      total: 2,
      results: [
        {media_reference: {id: media_cartoon.media_reference.id}},
      ]
    })
    ctx.assert.search_result(wallpaper_media_page_2, {
      total: 2,
      results: [
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })
    ctx.assert.search_result(wallpaper_media_page_3, {
      total: 2,
      results: []
    })

    // non existent tags should bubble up NotFoundError on the tag
    ctx.assert.throws(
      () => forager.media.search({query: {tags: ['nonexistent_tag']}}),
      errors.NotFoundError,
      'Tag "{"name":"nonexistent_tag","group":""}" does not exist'
    )
  })

  await ctx.subtest('search media grouping', async () => {
    /* two design proposals here. Just comment them out to get rid of compiler errors.
     * Ideally we should commit to one before building our UI
     *
     * So heres my logic with adding it to the MediaAction::search api.
     * Avoiding inputs changing the type returned by an output is useful,
     * but the ui display isnt going to care about different top level types.
     * It just needs to know how to render a particular item in the results

      ````````````````````````````````````````````````````````````````````````````````````````````````````````````````````````````
      ` // My TS type returns grouped search results alongside 'media_series' | 'media_file'
      ` const result = forager.media.search({group_by: {tag_group: 'art'}, query: {}})
      `
      ` // My TS type only returns grouped search results
      ` const result = forager.media.search_group_by({tag_group: 'art', query: {directory: ctx.resources.resources_directory}})
        console.log(result)
      `
      ````````````````````````````````````````````````````````````````````````````````````````````````````````````````````````````
     */
  })

  /*
  await ctx.subtest('filesystem browsing', () => {
    // basic workflows: starting at the top level dir
    const root_dir = path.parse(Deno.cwd()).root
    const root_result = forager.media.search({query: {filesystem: true}})
    ctx.assert.search_result(root_result, {
      total: 1,
      results: [
        {
          media_reference: { directory_path: root_dir }
        }
      ]
    })
    // then lets query the contents of that dir (directory: string implies filesystem: true)
    ctx.assert.search_result(forager.media.search({query: {directory: root_dir}}), {
      // a test might be ran from anywhere, so we can really only verify that something exists below the root here
      total: 1,
    })

    ctx.assert.search_result(forager.media.search({query: {directory: ctx.resources.resources_directory}}), {
      total: 3,
      results: [
        {media_reference: {id: media_doodle.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })

    // test exact file queries
    ctx.assert.search_result(forager.media.search({query: {filepath: media_cartoon.media_file.filepath}}), {
      total: 1,
      results: [
        {media_reference: {id: media_cartoon.media_reference.id}}
      ]
    })

    // test directory glob queries
    ctx.assert.search_result(forager.media.search({query: {filepath: `${root_dir}*`}}), {
      total: 3,
      results: [
        {media_reference: {id: media_doodle.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })

    // test file glob queries
    ctx.assert.search_result(forager.media.search({query: {filepath: `*${media_generated_art.media_file.filename}`}}), {
      total: 1,
      results: [
        {media_reference: {id: media_generated_art.media_reference.id}}
      ]
    })

    // TODO support a decent "cd .." workflow. Currently its only easy to go "down" directories
  })
  */

  await ctx.subtest('media update', async () => {
    media_doodle = forager.media.update(media_doodle.media_reference.id, {}, ['cat'])
    ctx.assert.object_match(media_doodle, {
      tags: [{name: 'cat', color: 'hsl(0, 70%, 55%)'}]
    })

    // ensure we can add the same tag twice in an update without duplicating the tag
    media_doodle = forager.media.update(media_doodle.media_reference.id, {}, ['cat', 'doodle', 'medium:digital'])

    ctx.assert.object_match(media_doodle, {
      tags: [
        {name: 'digital', group: 'medium', color: 'hsl(131, 70%, 55%)' },
        {name: 'doodle', group: '', color: 'hsl(0, 70%, 55%)'},
        {name: 'cat', group: '', color: 'hsl(0, 70%, 55%)'},
      ]
    })
  })

  await ctx.subtest('media upsert', async () => {
    // test creating new media with upsert, creating new tag "animal:cat"
    const cronch = await forager.media.upsert(ctx.resources.media_files['cat_cronch.mp4'], {}, ['cat', 'animal:cat'])
    ctx.assert.object_match(cronch, {
      tags: [
        {name: 'cat', group: '', color: 'hsl(0, 70%, 55%)'},
        {name: 'cat', group: 'animal', color: 'hsl(36, 70%, 55%)' },
      ]
    })

    // test updating existing media with upsert
    ctx.assert.equals(media_cartoon.media_reference.title, 'Ed Edd Eddy Screengrab')
    media_cartoon = await forager.media.upsert(ctx.resources.media_files["ed-edd-eddy.png"], {title: 'Ed Sparrow'}, ['cartoon', 'wallpaper'])
    ctx.assert.equals(media_cartoon.media_reference.title, 'Ed Sparrow')
  })

  await ctx.subtest('media update remove tag', async () => {
    let cronch = forager.media.get({filepath: ctx.resources.media_files['cat_cronch.mp4'] })
    ctx.assert.object_match(cronch, {
      tags: [
        {name: 'cat', group: '', color: 'hsl(0, 70%, 55%)'},
        {name: 'cat', group: 'animal', color: 'hsl(36, 70%, 55%)' },
      ]
    })
    cronch = forager.media.update(cronch.media_reference.id, undefined, {remove: ['cat']})
    ctx.assert.object_match(cronch, {
      tags: [
        {name: 'cat', group: 'animal', color: 'hsl(36, 70%, 55%)' },
      ]
    })
  })

  await ctx.subtest('media delete', async () => {
    ctx.assert.search_result(forager.media.search(), {
      total: 4,
    })

    await forager.media.delete({media_reference_id: media_doodle.media_reference.id})

    ctx.assert.search_result(forager.media.search(), {
      total: 3,
      results: [
        {media_file: {filepath: ctx.resources.media_files["cat_cronch.mp4"]}},
        {media_reference: {title: 'Ed Sparrow'}},
        {media_reference: {title: 'Generated Art'}},
      ]
    })
  })
  forager.close()
})

test('search sort', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_generated_art = await forager.media.create(ctx.resources.media_files['koch.tif'], {source_created_at: new Date('1/1/2023') })
  const media_cartoon = await forager.media.create(ctx.resources.media_files["ed-edd-eddy.png"], {source_created_at: new Date('1/1/2024')})
  const media_doodle = await forager.media.create(ctx.resources.media_files['cat_doodle.jpg'], {source_created_at: new Date('1/1/2025')})

  await ctx.subtest('source_created_at sort order', () => {
    const page_1 = forager.media.search({sort_by: 'source_created_at', order: 'desc', limit: 2})
    ctx.assert.search_result(page_1, {
      results: [
        {media_reference: {id: media_doodle.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
      ],
      total: 3
    })
    const page_2 = forager.media.search({sort_by: 'source_created_at', order: 'desc', limit: 2, cursor: page_1.cursor})
    ctx.assert.search_result(page_2, {
      results: [
        {media_reference: {id: media_generated_art.media_reference.id}},
      ],
      total: 3
    })
  })

  await ctx.subtest('created_at sort order', () => {
    // descending is the default sort order
    ctx.assert.search_result(forager.media.search({sort_by: 'created_at'}), {
      results: [
        {media_reference: {id: media_doodle.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })
    ctx.assert.search_result(forager.media.search({sort_by: 'created_at', order: 'asc'}), {
      results: [
        {media_reference: {id: media_generated_art.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_doodle.media_reference.id}},
      ]
    })
    ctx.assert.search_result(forager.media.search({sort_by: 'created_at', order: 'desc'}), {
      results: [
        {media_reference: {id: media_doodle.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_generated_art.media_reference.id}},
      ]
    })

    // TODO add more variable sorting tests with view_count once we can update media references
  })
})

test('search sort duration', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  // Create media with different durations
  // blink.gif - duration: 3.18
  const media_gif = await forager.media.create(ctx.resources.media_files['blink.gif'])
  // cat_cronch.mp4 - duration: 6.763
  const media_video = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'])
  // music_snippet.mp3 - duration: 6.92 (actual value from FFmpeg)
  const media_audio = await forager.media.create(ctx.resources.media_files['music_snippet.mp3'])

  // Create a media series to ensure it's properly excluded when sorting by duration
  // Series don't have media files, so they shouldn't appear in duration-sorted results
  const test_series = forager.series.create({title: 'test series'})

  await ctx.subtest('duration sort order ascending', () => {
    ctx.assert.search_result(forager.media.search({sort_by: 'duration', order: 'asc'}), {
      results: [
        {media_reference: {id: media_gif.media_reference.id}, media_file: {duration: 3.18}},
        {media_reference: {id: media_video.media_reference.id}, media_file: {duration: 6.763}},
        {media_reference: {id: media_audio.media_reference.id}, media_file: {duration: 6.92}},
      ]
    })
  })

  await ctx.subtest('duration sort order descending', () => {
    ctx.assert.search_result(forager.media.search({sort_by: 'duration', order: 'desc'}), {
      results: [
        {media_reference: {id: media_audio.media_reference.id}, media_file: {duration: 6.92}},
        {media_reference: {id: media_video.media_reference.id}, media_file: {duration: 6.763}},
        {media_reference: {id: media_gif.media_reference.id}, media_file: {duration: 3.18}},
      ]
    })
  })

  await ctx.subtest('duration sort with pagination', () => {
    const page_1 = forager.media.search({sort_by: 'duration', order: 'asc', limit: 2})
    ctx.assert.search_result(page_1, {
      results: [
        {media_reference: {id: media_gif.media_reference.id}},
        {media_reference: {id: media_video.media_reference.id}},
      ],
      total: 3
    })
    const page_2 = forager.media.search({sort_by: 'duration', order: 'asc', limit: 2, cursor: page_1.cursor})
    ctx.assert.search_result(page_2, {
      results: [
        {media_reference: {id: media_audio.media_reference.id}},
      ],
      total: 3
    })
  })

  await ctx.subtest('series excluded from duration sort', () => {
    // Verify the series exists in regular search but not in duration-sorted search
    // Regular search returns results in default order (by source_created_at desc)
    ctx.assert.search_result(forager.media.search(), {
      total: 4,
      results: [
        {media_reference: {id: test_series.media_reference.id}},
        {media_reference: {id: media_audio.media_reference.id}},
        {media_reference: {id: media_video.media_reference.id}},
        {media_reference: {id: media_gif.media_reference.id}},
      ]
    })

    // When sorting by duration, only media files should appear (series excluded)
    ctx.assert.search_result(forager.media.search({sort_by: 'duration', order: 'asc'}), {
      total: 3,
      results: [
        {media_reference: {id: media_gif.media_reference.id}},
        {media_reference: {id: media_video.media_reference.id}},
        {media_reference: {id: media_audio.media_reference.id}},
      ]
    })
  })

  await ctx.subtest('validate series and duration are mutually exclusive', () => {
    // Should throw error when using series filter with duration sort
    ctx.assert.throws(
      () => forager.media.search({query: {series: true}, sort_by: 'duration'}),
      errors.BadInputError,
      'Cannot use series filter with duration filter or duration sort'
    )

    // Should throw error when using series filter with duration filter
    ctx.assert.throws(
      () => forager.media.search({query: {series: true, duration: {min: {seconds: 1}}}}),
      errors.BadInputError,
      'Cannot use series filter with duration filter or duration sort'
    )

    // Should work fine with just series filter
    ctx.assert.search_result(forager.media.search({query: {series: true}}), {
      total: 1,
      results: [
        {media_reference: {id: test_series.media_reference.id}},
      ]
    })
  })
})

test('media search stars', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const art_1 = await forager.media.create(ctx.resources.media_files['koch.tif'], {stars: 0})

  ctx.assert.search_result(forager.media.search(), {
    total: 1
  })
  ctx.assert.search_result(forager.media.search({query: {stars: 1, stars_equality: "gte"}}), {
    total: 0
  })

  forager.media.update(art_1.media_reference.id, {stars: 2})

  ctx.assert.search_result(forager.media.search({query: {stars: 1, stars_equality: "gte"}}), {
    total: 1
  })
  ctx.assert.search_result(forager.media.search({query: {stars: 3, stars_equality: "gte"}}), {
    total: 0
  })
  ctx.assert.search_result(forager.media.search({query: {stars: 3, stars_equality: "eq"}}), {
    total: 0
  })
  ctx.assert.search_result(forager.media.search({query: {stars: 2, stars_equality: "eq"}}), {
    total: 1
  })
})

test('media search duration filter', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  // Create media with different durations
  // blink.gif - duration: 3.18
  const media_gif = await forager.media.create(ctx.resources.media_files['blink.gif'])
  // cat_cronch.mp4 - duration: 6.763
  const media_video = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'])
  // music_snippet.mp3 - duration: 6.92
  const media_audio = await forager.media.create(ctx.resources.media_files['music_snippet.mp3'])

  await ctx.subtest('filter with minimum duration', () => {
    // Filter for duration >= 6 seconds (should return video and audio)
    ctx.assert.search_result(forager.media.search({query: {duration: {min: {seconds: 6}}}}), {
      total: 2,
      results: [
        {media_reference: {id: media_audio.media_reference.id}},
        {media_reference: {id: media_video.media_reference.id}},
      ]
    })

    // Filter for duration >= 7 seconds (should return nothing)
    ctx.assert.search_result(forager.media.search({query: {duration: {min: {seconds: 7}}}}), {
      total: 0
    })
  })

  await ctx.subtest('filter with maximum duration', () => {
    // Filter for duration <= 6.763 seconds (should return gif and video)
    ctx.assert.search_result(forager.media.search({query: {duration: {max: {seconds: 6.763}}}}), {
      total: 2,
      results: [
        {media_reference: {id: media_video.media_reference.id}},
        {media_reference: {id: media_gif.media_reference.id}},
      ]
    })

    // Filter for duration <= 3 seconds (should return nothing)
    ctx.assert.search_result(forager.media.search({query: {duration: {max: {seconds: 3}}}}), {
      total: 0
    })
  })

  await ctx.subtest('filter with both min and max duration', () => {
    // Filter for 3 <= duration <= 7 seconds (should return all three)
    ctx.assert.search_result(forager.media.search({query: {duration: {min: {seconds: 3}, max: {seconds: 7}}}}), {
      total: 3,
      results: [
        {media_reference: {id: media_audio.media_reference.id}},
        {media_reference: {id: media_video.media_reference.id}},
        {media_reference: {id: media_gif.media_reference.id}},
      ]
    })

    // Filter for 4 <= duration <= 6.8 seconds (should return only video at 6.763)
    ctx.assert.search_result(forager.media.search({query: {duration: {min: {seconds: 4}, max: {seconds: 6.8}}}}), {
      total: 1,
      results: [
        {media_reference: {id: media_video.media_reference.id}},
      ]
    })

    // Filter for 3.5 <= duration <= 6.5 seconds (should return nothing - no media in this range)
    ctx.assert.search_result(forager.media.search({query: {duration: {min: {seconds: 3.5}, max: {seconds: 6.5}}}}), {
      total: 0
    })
  })

  await ctx.subtest('filter with different time units', () => {
    // Filter for duration >= 0.1 minutes (6 seconds) using minutes
    ctx.assert.search_result(forager.media.search({query: {duration: {min: {minutes: 0.1}}}}), {
      total: 2,
      results: [
        {media_reference: {id: media_audio.media_reference.id}},
        {media_reference: {id: media_video.media_reference.id}},
      ]
    })

    // Filter using mixed units: min = 3 seconds, max = 0.12 minutes (7.2 seconds)
    ctx.assert.search_result(forager.media.search({query: {duration: {min: {seconds: 3}, max: {minutes: 0.12}}}}), {
      total: 3,
      results: [
        {media_reference: {id: media_audio.media_reference.id}},
        {media_reference: {id: media_video.media_reference.id}},
        {media_reference: {id: media_gif.media_reference.id}},
      ]
    })
  })
})

test('search group by', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  let generated_art = await forager.media.create(
    ctx.resources.media_files['koch.tif'],
    { title: 'Generated Art', stars: 2 },
    ['artist:andrew', 'generated', 'colors:black', 'wallpaper']
  )
  await ctx.timeout(10)
  const ed_edd_eddy = await forager.media.create(
    ctx.resources.media_files["ed-edd-eddy.png"],
    {title: 'Ed Edd Eddy Screengrab'},
    ['artist:bob']
  )
  await ctx.timeout(10)
  const cat_doodle = await forager.media.create(
    ctx.resources.media_files['cat_doodle.jpg'],
    {title: 'Cat Doodle'},
    ['artist:andrew']
  )
  await ctx.timeout(10)
  const succulentsaur = await forager.media.create(
    ctx.resources.media_files['Succulentsaur.mp4'],
    {title: 'Succulentsaur'},
    ['artist:andrew']
  )

  await ctx.timeout(10)
  let cat_cronch = await forager.media.create(
    ctx.resources.media_files['cat_cronch.mp4'],
    {title: 'Cat Video'},
    ['artist:alice']
  )

  // also add media without any tags that shouldnt show up in the group calls
  await ctx.timeout(10)
  await forager.media.create(
    ctx.resources.media_files['blink.gif'],
    {},
    ['meme']
  )

  ctx.assert.group_result(
    forager.media.group({
      group_by: {tag_group: 'artist'}
    }),
    {
      total: 3,
      results: [
        { media_type: 'grouped', group: {value: 'andrew', count: 3} },
        { media_type: 'grouped', group: {value: 'bob', count: 1} },
        { media_type: 'grouped', group: {value: 'alice', count: 1} },
      ]
    }
  )

  await ctx.subtest('pagination', () => {
    const results_1_2 = forager.media.group({ group_by: {tag_group: 'artist'}, limit: 2})
    ctx.assert.not_equals(results_1_2.cursor, undefined)
    const results_3 = forager.media.group({ group_by: {tag_group: 'artist'}, limit: 2, cursor: results_1_2.cursor})
    ctx.assert.group_result(results_1_2, {
      total: 3,
      results: [
        { media_type: 'grouped', group: {value: 'andrew', count: 3} },
        { media_type: 'grouped', group: {value: 'bob', count: 1} },
      ]
    })
    ctx.assert.group_result(results_3, {
      total: 3,
      results: [
        { media_type: 'grouped', group: {value: 'alice', count: 1} },
      ]
    })
  })

  await ctx.subtest('with tag filter', () => {
    // assert adding a tag filter will strip out the other media with 'artist:' tags but no ':generated' tag
    ctx.assert.group_result(
      forager.media.group({
        group_by: {tag_group: 'artist'},
        query: { tags: ['generated']}
      }),
      {
        total: 1,
        results: [
          { media_type: 'grouped', group: {value: 'andrew', count: 1} },
        ]
      }
    )

    // assert this still works with multiple tags
    ctx.assert.group_result(
      forager.media.group({
        group_by: {tag_group: 'artist'},
        query: { tags: ['generated', 'colors:black']}
      }),
      {
        total: 1,
        results: [
          { media_type: 'grouped', group: {value: 'andrew', count: 1} },
        ]
      }
    )

    // assert that a non matching tag has no results
    ctx.assert.group_result(
      forager.media.group({
        group_by: {tag_group: 'artist'},
        query: { tags: ['meme']}
      }),
      {
        total: 0,
        results: []
      }
    )
  })

  await ctx.subtest('with grouped_media_limit', () => {
    const group_results = forager.media.group({
      group_by: {tag_group: 'artist'},
      grouped_media: {limit: 2},
    })
    ctx.assert.group_result(group_results, {
      total: 3,
      results: [
        {
          media_type: 'grouped',
          group: {
            value: 'andrew',
            count: 3,
            media: [
              {media_reference: {id: succulentsaur.media_reference.id}} as any,
              {media_reference: {id: cat_doodle.media_reference.id}} as any,
              // koch.tif is not present because we only asked for 2 media
            ]
          }
        },
        {
          media_type: 'grouped',
          group: {
            value: 'bob',
            count: 1,
            media: [
              {media_reference: {id: ed_edd_eddy.media_reference.id}} as any,
            ]
          }
        },
        {
          media_type: 'grouped',
          group: {
            value: 'alice',
            count: 1,
            media: [
              {media_reference: {id: cat_cronch.media_reference.id}} as any,
            ]
          }
        },
      ]
    })
  })

  await ctx.subtest('with sort_by / order params', async () => {
    const group_sorted_by_count_desc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'count',
      order: 'desc'
    })
    ctx.assert.equals(group_sorted_by_count_desc.results[0].group.count, 3)
    ctx.assert.equals(group_sorted_by_count_desc.results[1].group.count, 1)
    ctx.assert.equals(group_sorted_by_count_desc.results[2].group.count, 1)

    const group_sorted_by_count_asc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'count',
      order: 'asc'
    })
    ctx.assert.equals(group_sorted_by_count_asc.results[0].group.count, 1)
    ctx.assert.equals(group_sorted_by_count_asc.results[1].group.count, 1)
    ctx.assert.equals(group_sorted_by_count_asc.results[2].group.count, 3)

    const group_sorted_by_created_at_desc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'created_at',
      order: 'desc',
    })
    ctx.assert.equals(group_sorted_by_created_at_desc.results[0].group.value, 'alice')
    ctx.assert.equals(group_sorted_by_created_at_desc.results[0].group.created_at, cat_cronch.media_reference.created_at)
    ctx.assert.equals(group_sorted_by_created_at_desc.results[1].group.value, 'andrew')
    ctx.assert.equals(group_sorted_by_created_at_desc.results[1].group.created_at, succulentsaur.media_reference.created_at)
    ctx.assert.equals(group_sorted_by_created_at_desc.results[2].group.value, 'bob')
    ctx.assert.equals(group_sorted_by_created_at_desc.results[2].group.created_at, ed_edd_eddy.media_reference.created_at)

    const group_sorted_by_created_at_asc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'created_at',
      order: 'asc',
    })
    ctx.assert.equals(group_sorted_by_created_at_asc.results[0].group.value, 'andrew')
    // note that the value for 'created_at' is now the oldest value in this group, it is used for sorting, and also I believe it is usedful in the UI
    ctx.assert.equals(group_sorted_by_created_at_asc.results[0].group.created_at, generated_art.media_reference.created_at)
    ctx.assert.equals(group_sorted_by_created_at_asc.results[1].group.value, 'bob')
    ctx.assert.equals(group_sorted_by_created_at_asc.results[1].group.created_at, ed_edd_eddy.media_reference.created_at)
    ctx.assert.equals(group_sorted_by_created_at_asc.results[2].group.value, 'alice')
    ctx.assert.equals(group_sorted_by_created_at_asc.results[2].group.created_at, cat_cronch.media_reference.created_at)

    const group_sorted_by_last_viewed_at_desc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'source_created_at',
      order: 'desc',
    })

    ctx.assert.object_match(group_sorted_by_last_viewed_at_desc.results[0].group, { value: 'bob', last_viewed_at: null })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_desc.results[1].group, { value: 'andrew', last_viewed_at: null })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_desc.results[2].group, { value: 'alice', last_viewed_at: null })

    forager.views.start({media_reference_id: cat_cronch.media_reference.id})
    cat_cronch = forager.media.get({media_reference_id: cat_cronch.media_reference.id}) as MediaFileResponse
    ctx.assert.not_equals(cat_cronch.media_reference.last_viewed_at, null)
    await ctx.timeout(10)
    forager.views.start({media_reference_id: generated_art.media_reference.id})
    generated_art = forager.media.get({media_reference_id: generated_art.media_reference.id}) as MediaFileResponse
    ctx.assert.not_equals(generated_art.media_reference.last_viewed_at, null)
    const group_sorted_by_last_viewed_at_desc_2 = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'last_viewed_at',
      order: 'desc',
    })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_desc_2.results[0].group, { value: 'andrew', last_viewed_at: generated_art.media_reference.last_viewed_at })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_desc_2.results[1].group, { value: 'alice', last_viewed_at: cat_cronch.media_reference.last_viewed_at })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_desc_2.results[2].group, { value: 'bob', last_viewed_at: null })

    const group_sorted_by_last_viewed_at_asc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'last_viewed_at',
      order: 'asc',
    })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_asc.results[0].group, { value: 'alice', last_viewed_at: cat_cronch.media_reference.last_viewed_at })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_asc.results[1].group, { value: 'andrew', last_viewed_at: generated_art.media_reference.last_viewed_at })
    ctx.assert.object_match(group_sorted_by_last_viewed_at_asc.results[2].group, { value: 'bob', last_viewed_at: null })
  })

  await ctx.subtest('with grouped_media duration sort', async () => {
    // Test sorting grouped media by duration using already created videos
    // Succulentsaur.mp4 and cat_cronch.mp4 both have durations and artist tags
    // Succulentsaur.mp4 - has artist:andrew tag
    // cat_cronch.mp4 - duration: 6.763, has artist:alice tag

    // Create music_snippet.mp3 with duration 6.92
    const music_snippet = await forager.media.create(
      ctx.resources.media_files['music_snippet.mp3'],
      {title: 'Music Snippet'},
      ['artist:alice']
    )

    // Test sorting grouped media by duration (ascending)
    // All groups are returned, but we check Alice's group which has:
    // cat_cronch (6.763) and music_snippet (6.92) sorted by duration
    const group_with_duration_sort_asc = forager.media.group({
      group_by: {tag_group: 'artist'},
      grouped_media: {limit: 10, sort_by: 'duration', order: 'asc'},
      order: 'desc'
    })
    ctx.assert.list_deep_partial(group_with_duration_sort_asc.results, [
      { group: { value: 'andrew', count: 3 } },
      { group: { value: 'alice', count: 2 } },
      { group: { value: 'bob', count: 1 } },
    ])
    ctx.assert.list_deep_partial(group_with_duration_sort_asc.results[1].group.media!, [
      { media_reference: { id: cat_cronch.media_reference.id }, media_file: { duration: 6.763 } },
      { media_reference: { id: music_snippet.media_reference.id }, media_file: { duration: 6.92 } },
    ])
    ctx.assert.list_deep_partial(group_with_duration_sort_asc.results[2].group.media!, [
      { media_reference: { id: ed_edd_eddy.media_reference.id }, media_file: { duration: 0 } },
    ])

    // Test sorting grouped media by duration (descending)
    const group_with_duration_sort_desc = forager.media.group({
      group_by: {tag_group: 'artist'},
      grouped_media: {limit: 10, sort_by: 'duration', order: 'desc'},
      order: 'desc'
    })
    ctx.assert.list_deep_partial(group_with_duration_sort_desc.results, [
      { group: { value: 'andrew', count: 3 } },
      { group: { value: 'alice', count: 2 } },
      { group: { value: 'bob', count: 1 } },
    ])
    ctx.assert.list_deep_partial(group_with_duration_sort_desc.results[0].group.media!, [
      { media_reference: { id: succulentsaur.media_reference.id }, media_file: { duration: 16.733333 } },
      { media_reference: { id: cat_doodle.media_reference.id }, media_file: { duration: 0 } },
      { media_reference: { id: generated_art.media_reference.id }, media_file: { duration: 0 } },
    ])
    // same 'artist:alice' tag group as above, media is now sorted by descending duration
    ctx.assert.list_deep_partial(group_with_duration_sort_desc.results[1].group.media!, [
      { media_reference: { id: music_snippet.media_reference.id }, media_file: { duration: 6.92 } },
      { media_reference: { id: cat_cronch.media_reference.id }, media_file: { duration: 6.763 } },
    ])
  })

  await ctx.subtest('with group sort_by duration', async () => {
    // Test sorting the groups themselves by duration
    // This is different from grouped_media duration sort - here we sort the groups by their min/max duration

    // Group by artist and sort groups by duration (ascending = MIN duration)
    const groups_sorted_by_duration_asc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'duration',
      order: 'asc'
    })

    // alice group has cat_cronch (6.763) and music_snippet (6.92) - MIN: 6.763
    // andrew group has succulentsaur (16.733333), cat_doodle (0), generated_art (0) - MIN: 0
    // bob group has ed_edd_eddy (0) - MIN: 0
    // When sorting by MIN duration ascending, andrew and bob should come before alice

    const alice_group = groups_sorted_by_duration_asc.results.find(r => r.group.value === 'alice')
    ctx.assert.not_equals(alice_group, undefined)
    ctx.assert.equals(alice_group!.group.count, 2)
    // Alice's min duration is 6.763 from cat_cronch
    ctx.assert.equals(alice_group!.group.duration, 6.763)

    // Group by artist and sort groups by duration (descending = MAX duration)
    const groups_sorted_by_duration_desc = forager.media.group({
      group_by: {tag_group: 'artist'},
      sort_by: 'duration',
      order: 'desc'
    })

    // alice group MAX: 6.92
    // andrew group MAX: 16.733333
    // bob group MAX: 0
    // When sorting by MAX duration descending, andrew should come first, then alice, then bob

    ctx.assert.list_deep_partial(groups_sorted_by_duration_desc.results, [
      { group: { value: 'andrew', count: 3, duration: 16.733333 } },
      { group: { value: 'alice', count: 2, duration: 6.92 } },
      { group: { value: 'bob', count: 1, duration: 0 } },
    ])
  })
})

test('video media', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  let media_cronch = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'], {}, ['cat'])
  // ensure we have the exact right amount
  ctx.assert.equals(media_cronch.thumbnails.total, 18)
  ctx.assert.equals(media_cronch.thumbnails.results.length, 1)
  ctx.assert.equals(media_cronch.media_file.media_type, 'VIDEO')
  ctx.assert.equals(media_cronch.media_file.content_type, 'video/mp4')
  ctx.assert.equals(media_cronch.media_file.audio, true)
  ctx.assert.equals(media_cronch.thumbnails.results[0].media_timestamp, 0)
  ctx.assert.equals(path.basename(media_cronch.thumbnails.results[0].filepath), '0001.jpg')

  const media_art_timelapse = await forager.media.create(ctx.resources.media_files['Succulentsaur.mp4'], {}, ['art', 'timelapse'])
  ctx.assert.equals(media_art_timelapse.thumbnails.total, 18)
  ctx.assert.equals(media_art_timelapse.thumbnails.results.length, 1)
  ctx.assert.equals(media_art_timelapse.media_file.media_type, 'VIDEO')
  ctx.assert.equals(media_art_timelapse.media_file.content_type, 'video/mp4')
  ctx.assert.equals(media_art_timelapse.media_file.audio, false)
  ctx.assert.equals(media_art_timelapse.thumbnails.results[0].media_timestamp, 0)

  ctx.assert.search_result(forager.media.search({ query: {tags: ['cat']}}), {
    total: 1,
    results: [
      {
        thumbnails: {
          results: [
            {
              // we have special logic where asking for a singular timestamp will retrieve the most ideal preview of the media
              // in the future, we should make this a more holistic pattern
              media_timestamp: 0.766667,
            }
          ]
      }}
    ]
  })

  const media_cronch_thumbnails_all_search = forager.media.search({query: {tags: ['cat']}, thumbnail_limit: -1 })
  const media_cronch_thumbnails_all = media_cronch_thumbnails_all_search.results[0].thumbnails.results

  // just some basic assumptions about thumbnail timestamp distribution
  ctx.assert.equals(media_cronch_thumbnails_all.at(0)?.media_timestamp, 0)
  ctx.assert.equals(media_cronch_thumbnails_all.at(-1)?.media_timestamp! > 0, true)
  ctx.assert.equals(media_cronch_thumbnails_all.at(-1)?.media_timestamp! < media_cronch.media_file.duration, true)

  await ctx.subtest('keypoints', async () => {
    // media_cronch = await forager.media.update(media_cronch.media_reference.id, {}, [])
    // media_cronch = await forager.media.keypoints(media_cronch.media_reference.id, {'add': [{tag: 'crunch', timestamp: 1.4}]})
    const sound_byte_keypoint = await forager.keypoints.create({
      media_reference_id: media_cronch.media_reference.id,
      tag: 'sound_byte',
      start_timestamp: 5.200
    })
    ctx.assert.equals(sound_byte_keypoint.duration, 0)
    ctx.assert.equals(sound_byte_keypoint.media_timestamp, 5.2)

    const bite_keypoint = await forager.keypoints.create({
      media_reference_id: media_cronch.media_reference.id,
      tag: 'bite',
      start_timestamp: 4.700,
      end_timestamp: 5.100,
    })
    ctx.assert.equals(bite_keypoint.duration, 0.39999999999999947)
    // just documenting some weird floating point arithmetic here, if we use a non js language to ingest this keypoint data, things might not work as expected
    ctx.assert.equals(4.7 + 0.39999999999999947, 5.1)
    ctx.assert.equals(bite_keypoint.media_timestamp, 4.7)

    ctx.assert.equals(media_cronch.media_file.duration, 6.763)
    ctx.assert.list_partial(forager.media.get({media_reference_id: media_cronch.media_reference.id}).thumbnails.results, [
      { kind: "standard", media_timestamp: 0 },
      { kind: "standard", media_timestamp: 0.366667 },
      { kind: "standard", media_timestamp: 0.766667 },
      { kind: "standard", media_timestamp: 1.166667 },
      { kind: "standard", media_timestamp: 1.566667 },
      { kind: "standard", media_timestamp: 1.966667 },
      { kind: "standard", media_timestamp: 2.366667 },
      { kind: "standard", media_timestamp: 2.766667 },
      { kind: "standard", media_timestamp: 3.166667 },
      { kind: "standard", media_timestamp: 3.533333 },
      { kind: "standard", media_timestamp: 3.933333 },
      { kind: "standard", media_timestamp: 4.333333 },
      { kind: "keypoint", media_timestamp: 4.7 },
      { kind: "standard", media_timestamp: 4.733333 },
      { kind: "standard", media_timestamp: 5.133333 },
      { kind: "keypoint", media_timestamp: 5.2 },
      { kind: "standard", media_timestamp: 5.533333 },
      { kind: "standard", media_timestamp: 5.933333 },
      { kind: "standard", media_timestamp: 6.333333 },
      { kind: "standard", media_timestamp: 6.7 }
    ], (a, b) => a.media_timestamp - b.media_timestamp)

    // assert tags are created as well
    ctx.assert.list_partial(forager.media.get({media_reference_id: media_cronch.media_reference.id}).tags, [
      {name: 'bite'},
      {name: 'cat'},
      {name: 'sound_byte'},
    ], (a, b) => a.name.localeCompare(b.name))
  })

  await ctx.subtest('keypoint thumbnail file generation', async () => {
    const checksums = {
      cronch: '92a575edcc4c5b5b4dd2b3b0908aded951b8c022e0c85ecd6a5a78a4f30fefce',
    }
    const cronch_thumbnails_folder = path.join(forager.config.thumbnails.folder, '92', checksums.cronch)
    const read_thumbnails = await Array.fromAsync(fs.walk(cronch_thumbnails_folder))
    const read_thumbnails_sorted = read_thumbnails.map(entry => entry.path).sort((a,b) => a.localeCompare(b))
    ctx.assert.equals(read_thumbnails_sorted, [
      cronch_thumbnails_folder,
      path.join(cronch_thumbnails_folder, '0001.jpg'),
      path.join(cronch_thumbnails_folder, '0002.jpg'),
      path.join(cronch_thumbnails_folder, '0003.jpg'),
      path.join(cronch_thumbnails_folder, '0004.jpg'),
      path.join(cronch_thumbnails_folder, '0005.jpg'),
      path.join(cronch_thumbnails_folder, '0006.jpg'),
      path.join(cronch_thumbnails_folder, '0007.jpg'),
      path.join(cronch_thumbnails_folder, '0008.jpg'),
      path.join(cronch_thumbnails_folder, '0009.jpg'),
      path.join(cronch_thumbnails_folder, '0010.jpg'),
      path.join(cronch_thumbnails_folder, '0011.jpg'),
      path.join(cronch_thumbnails_folder, '0012.jpg'),
      path.join(cronch_thumbnails_folder, '0013.jpg'),
      path.join(cronch_thumbnails_folder, '0014.jpg'),
      path.join(cronch_thumbnails_folder, '0015.jpg'),
      path.join(cronch_thumbnails_folder, '0016.jpg'),
      path.join(cronch_thumbnails_folder, '0017.jpg'),
      path.join(cronch_thumbnails_folder, '0018.jpg'),
      path.join(cronch_thumbnails_folder, 'keypoints'),
      path.join(cronch_thumbnails_folder, 'keypoints', '0004.7.jpg'),
      path.join(cronch_thumbnails_folder, 'keypoints', '0005.2.jpg'),
    ])
  })

  await ctx.subtest('keypoints in search', async () => {
    // basic search, just ensure there are two files in the db
    ctx.assert.search_result(forager.media.search(), {
      total: 2,
      results: [
        {media_file: {filepath: ctx.resources.media_files["Succulentsaur.mp4"]}},
        {media_file: {filepath: ctx.resources.media_files["cat_cronch.mp4"]}},
      ]
    })

    // assert that when specifying a keypoint, we return the keypoint thumbnail
    ctx.assert.search_result(forager.media.search({query: {keypoint: 'bite'}}), {
      total: 1,
      results: [{
        media_file: {filepath: ctx.resources.media_files["cat_cronch.mp4"]},
        thumbnails: {
          total: 20,
          results: [
            {
              // assert that the first returned timestamp is the keypoint (this just makes previews nicer in the gui)
              media_timestamp: 4.7
            }
          ]
        }
      }]
    })

    // when we dont use keypoints in search, assert that we return the first timestamp thumbnail (default behavior)
    ctx.assert.search_result(forager.media.search({query: {tags: ['cat']}}), {
      results: [{
        thumbnails: {
          total: 20,
          results: [
            {
              // we have special logic where asking for a singular timestamp will retrieve the most ideal preview of the media
              // in the future, we should make this a more holistic pattern
              media_timestamp: 0.766667,
            }
          ]
        }
      }]
    })

  })

  await ctx.subtest('media deletes', async () => {
    // ensure that deletes work with video
    await forager.media.delete({media_reference_id: media_cronch.media_reference.id})
    media_cronch = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'], {}, ['cat'])

    ctx.assert.equals(media_cronch.thumbnails.total, 18)
    ctx.assert.equals(media_cronch.thumbnails.results.length, 1)
    ctx.assert.equals(media_cronch.media_file.media_type, 'VIDEO')
    ctx.assert.equals(media_cronch.media_file.content_type, 'video/mp4')
    ctx.assert.equals(media_cronch.thumbnails.results[0].media_timestamp, 0)
  })
})

test('animated webp media', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_nyan = await forager.media.create(ctx.resources.media_files['nyan_cat.webp'], {title: 'Nyan Cat'}, ['meme'])
  ctx.assert.equals(media_nyan.media_file.media_type, 'IMAGE')
  ctx.assert.equals(media_nyan.media_file.content_type, 'image/webp')
  ctx.assert.equals(media_nyan.media_file.codec, 'webp_anim')
  ctx.assert.equals(media_nyan.media_file.width, 400)
  ctx.assert.equals(media_nyan.media_file.height, 400)
  ctx.assert.equals(media_nyan.media_file.animated, true)
  ctx.assert.equals(media_nyan.media_file.duration, 0.84)
  ctx.assert.equals(media_nyan.media_file.framecount, 12)
  ctx.assert.equals(media_nyan.media_file.audio, false)
  ctx.assert.equals(media_nyan.media_file.filepath, ctx.resources.media_files['nyan_cat.webp'])

  // fewer frames than the thumbnail cap, so every frame becomes a thumbnail
  const thumbnails = forager.media.get({media_reference_id: media_nyan.media_reference.id}).thumbnails
  ctx.assert.equals(thumbnails.total, 12)
  ctx.assert.equals(
    thumbnails.results.map(thumbnail => thumbnail.media_timestamp),
    [0, 0.07, 0.14, 0.21, 0.28, 0.35, 0.42, 0.49, 0.56, 0.63, 0.7, 0.77],
  )
})

test('search query.animated', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_generated_art = await forager.media.create(ctx.resources.media_files['koch.tif'])
  const media_cartoon = await forager.media.create(ctx.resources.media_files["ed-edd-eddy.png"])
  const media_gif = await forager.media.create(ctx.resources.media_files['blink.gif'])
  const media_doodle = await forager.media.create(ctx.resources.media_files['cat_doodle.jpg'])
  const media_video = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'])

  ctx.assert.search_result(forager.media.search(), {
    results: [
      {media_reference: {id: media_video.media_reference.id}, media_file: {animated: true}},
      {media_reference: {id: media_doodle.media_reference.id}, media_file: {animated: false}},
      {media_reference: {id: media_gif.media_reference.id}, media_file: {animated: true}},
      {media_reference: {id: media_cartoon.media_reference.id}, media_file: {animated: false}},
      {media_reference: {id: media_generated_art.media_reference.id}, media_file: {animated: false}},
    ]
  })

  // now lets prove that we only retrieve animated media with the query.animated filter
  ctx.assert.search_result(forager.media.search({query: {animated: true}}), {
    results: [
      {media_reference: {id: media_video.media_reference.id}, media_file: {animated: true}},
      {media_reference: {id: media_gif.media_reference.id}, media_file: {animated: true}},
    ]
  })
})

test('search query.media_type', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_generated_art = await forager.media.create(ctx.resources.media_files['koch.tif'])
  const media_cartoon = await forager.media.create(ctx.resources.media_files["ed-edd-eddy.png"])
  const media_gif = await forager.media.create(ctx.resources.media_files['blink.gif'])
  const media_doodle = await forager.media.create(ctx.resources.media_files['cat_doodle.jpg'])
  const media_video = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'])
  const media_audio = await forager.media.create(ctx.resources.media_files['music_snippet.mp3'])

  // baseline: all media is returned with no filter
  ctx.assert.search_result(forager.media.search(), {
    total: 6,
    results: [
      {media_reference: {id: media_audio.media_reference.id}, media_file: {media_type: 'AUDIO'}},
      {media_reference: {id: media_video.media_reference.id}, media_file: {media_type: 'VIDEO'}},
      {media_reference: {id: media_doodle.media_reference.id}, media_file: {media_type: 'IMAGE'}},
      {media_reference: {id: media_gif.media_reference.id}, media_file: {media_type: 'IMAGE'}},
      {media_reference: {id: media_cartoon.media_reference.id}, media_file: {media_type: 'IMAGE'}},
      {media_reference: {id: media_generated_art.media_reference.id}, media_file: {media_type: 'IMAGE'}},
    ]
  })

  // media_type: 'IMAGE' returns only image media files (including animated images like gifs)
  ctx.assert.search_result(forager.media.search({query: {media_type: 'IMAGE'}}), {
    total: 4,
    results: [
      {media_reference: {id: media_doodle.media_reference.id}, media_file: {media_type: 'IMAGE', animated: false}},
      {media_reference: {id: media_gif.media_reference.id}, media_file: {media_type: 'IMAGE', animated: true}},
      {media_reference: {id: media_cartoon.media_reference.id}, media_file: {media_type: 'IMAGE', animated: false}},
      {media_reference: {id: media_generated_art.media_reference.id}, media_file: {media_type: 'IMAGE', animated: false}},
    ]
  })

  // media_type: 'VIDEO' returns only the mp4
  ctx.assert.search_result(forager.media.search({query: {media_type: 'VIDEO'}}), {
    total: 1,
    results: [
      {media_reference: {id: media_video.media_reference.id}, media_file: {media_type: 'VIDEO'}},
    ]
  })

  // media_type: 'AUDIO' returns only the mp3
  ctx.assert.search_result(forager.media.search({query: {media_type: 'AUDIO'}}), {
    total: 1,
    results: [
      {media_reference: {id: media_audio.media_reference.id}, media_file: {media_type: 'AUDIO'}},
    ]
  })

  // media_type and animated combine via AND: animated images only (the gif)
  ctx.assert.search_result(forager.media.search({query: {media_type: 'IMAGE', animated: true}}), {
    total: 1,
    results: [
      {media_reference: {id: media_gif.media_reference.id}, media_file: {media_type: 'IMAGE', animated: true}},
    ]
  })
})

test('search query.text_search', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_snowflake = await forager.media.create(ctx.resources.media_files['koch.tif'], {
    title: 'Fractal Snowflake',
    description: 'a recursive snowflake rendered as a tiff',
    metadata: {artist: 'Helge von Koch', software: 'blender'},
  }, ['artist:andrew'])
  const media_cartoon = await forager.media.create(ctx.resources.media_files['ed-edd-eddy.png'], {
    title: 'Cartoon Screengrab',
    description: 'three boys loitering in a cul de sac',
    metadata: {studio: 'a.k.a. Cartoon'},
  }, ['artist:bob'])
  const media_kitten = await forager.media.create(ctx.resources.media_files['cat_doodle.jpg'], {
    title: 'Kitten Sketch',
    description: 'a pencil drawing of a napping kitten',
    metadata: {location: 'Montréal'},
  }, ['artist:andrew'])

  // a bare string searches every indexed field
  await ctx.subtest('string shorthand searches all fields', () => {
    // 'snowflake' appears in both the title and description of one media reference
    ctx.assert.search_result(forager.media.search({query: {text_search: 'snowflake'}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
    // 'blender' only appears in metadata
    ctx.assert.search_result(forager.media.search({query: {text_search: 'blender'}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
    // 'doodle' only appears in the filepath
    ctx.assert.search_result(forager.media.search({query: {text_search: 'doodle'}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
    // 'cartoon' appears in the title of one reference and the metadata of the same one
    ctx.assert.search_result(forager.media.search({query: {text_search: 'cartoon'}}), {
      total: 1,
      results: [{media_reference: {id: media_cartoon.media_reference.id}}],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: 'nonexistent'}}), {
      total: 0,
      results: [],
    })
  })

  await ctx.subtest('restricting the search to a single field', () => {
    // 'kitten' is in both the title and the description
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'kitten', fields: ['title']}}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
    // 'napping' is only in the description, so a title-only search misses it
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'napping', fields: ['title']}}}), {
      total: 0,
      results: [],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'napping', fields: ['description']}}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
    // metadata is indexed as raw json, so both keys and values are searchable
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'software', fields: ['metadata']}}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'blender', fields: ['title', 'description']}}}), {
      total: 0,
      results: [],
    })
    // filepaths are tokenized on their separators
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'koch', fields: ['filepath']}}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
    // 'koch' is in the snowflake metadata too, so a metadata search finds the same reference
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'koch', fields: ['metadata']}}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
  })

  await ctx.subtest('searching multiple fields at once', () => {
    // 'eddy' is in the ed-edd-eddy filepath and 'screengrab' is in its title. Each term is required,
    // so only a search that covers both fields matches
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'eddy screengrab', fields: ['title', 'filepath']}}}), {
      total: 1,
      results: [{media_reference: {id: media_cartoon.media_reference.id}}],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'eddy screengrab', fields: ['title']}}}), {
      total: 0,
      results: [],
    })
  })

  await ctx.subtest('multiple terms are required together', () => {
    ctx.assert.search_result(forager.media.search({query: {text_search: 'fractal snowflake'}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
    // 'fractal' and 'kitten' each match a different media reference, so nothing matches both
    ctx.assert.search_result(forager.media.search({query: {text_search: 'fractal kitten'}}), {
      total: 0,
      results: [],
    })
  })

  await ctx.subtest('a trailing asterisk is a prefix search', () => {
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'snow*', fields: ['title']}}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
    // without the asterisk a partial word does not match
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'snow', fields: ['title']}}}), {
      total: 0,
      results: [],
    })
    // prefixes can match more than one media reference
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'c*', fields: ['title']}}}), {
      total: 1,
      results: [{media_reference: {id: media_cartoon.media_reference.id}}],
    })
  })

  await ctx.subtest('searches ignore case and diacritics', () => {
    ctx.assert.search_result(forager.media.search({query: {text_search: 'SNOWFLAKE'}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'montreal', fields: ['metadata']}}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'Montréal', fields: ['metadata']}}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
  })

  await ctx.subtest('text search combines with other filters', () => {
    // every resource lives in the same folder, so this term matches all three media references
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'resources', fields: ['filepath']}}}), {
      total: 3,
      results: [
        {media_reference: {id: media_kitten.media_reference.id}},
        {media_reference: {id: media_cartoon.media_reference.id}},
        {media_reference: {id: media_snowflake.media_reference.id}},
      ],
    })
    // ...and narrowing it with another filter applies both
    ctx.assert.search_result(forager.media.search({
      query: {text_search: {query: 'resources', fields: ['filepath']}, filepath: '*.png'},
    }), {
      total: 1,
      results: [{media_reference: {id: media_cartoon.media_reference.id}}],
    })
  })

  await ctx.subtest('fts5 syntax in user input is searched literally', () => {
    // fts5 operators and column filters are searched as plain words instead of being interpreted.
    // None of these match, because every term is required and no field contains these words
    for (const query of ['AND', 'OR', 'NOT', 'NEAR', 'title:snowflake', 'snowflake OR kitten']) {
      ctx.assert.equals(
        forager.media.search({query: {text_search: query}}).total,
        0,
        `expected text search ${JSON.stringify(query)} to match nothing`,
      )
    }

    // punctuation is not query syntax either, it is simply ignored by the tokenizer
    for (const query of ['"snowflake', 'snowflake)', '(snowflake)', 'snowflake^']) {
      ctx.assert.equals(
        forager.media.search({query: {text_search: query}}).total,
        1,
        `expected text search ${JSON.stringify(query)} to match the snowflake media`,
      )
    }

    // a term whose only content is punctuation is dropped rather than voiding the whole search
    ctx.assert.search_result(forager.media.search({query: {text_search: 'snowflake -'}}), {
      total: 1,
      results: [{media_reference: {id: media_snowflake.media_reference.id}}],
    })

    // ...but a search with nothing searchable left is a bad input
    ctx.assert.throws(() => forager.media.search({query: {text_search: '---'}}), errors.BadInputError)
    ctx.assert.throws(() => forager.media.search({query: {text_search: ''}}), errors.BadInputError)
  })

  await ctx.subtest('group by search applies the text search filter', () => {
    // baseline: every media reference is grouped by its artist tag
    ctx.assert.group_result(forager.media.group({group_by: {tag_group: 'artist'}}), {
      total: 2,
      results: [
        {media_type: 'grouped', group: {value: 'andrew', count: 2}},
        {media_type: 'grouped', group: {value: 'bob', count: 1}},
      ],
    })

    // a text search narrows the media that gets grouped, which changes the group counts
    ctx.assert.group_result(forager.media.group({
      group_by: {tag_group: 'artist'},
      query: {text_search: 'snowflake'},
    }), {
      total: 1,
      results: [
        {media_type: 'grouped', group: {value: 'andrew', count: 1}},
      ],
    })

    // ...and can filter every group away entirely
    ctx.assert.group_result(forager.media.group({
      group_by: {tag_group: 'artist'},
      query: {text_search: {query: 'blender', fields: ['title']}},
    }), {
      total: 0,
      results: [],
    })
  })

  await ctx.subtest('the index tracks media info updates', () => {
    forager.media.update(media_kitten.media_reference.id, {
      title: 'Puppy Sketch',
      description: 'a pencil drawing of a napping puppy',
      metadata: {location: 'Toronto'},
    })

    ctx.assert.search_result(forager.media.search({query: {text_search: 'puppy'}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: 'kitten'}}), {
      total: 0,
      results: [],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'toronto', fields: ['metadata']}}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'montreal', fields: ['metadata']}}}), {
      total: 0,
      results: [],
    })
    // the filepath is untouched by a media info update
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'doodle', fields: ['filepath']}}}), {
      total: 1,
      results: [{media_reference: {id: media_kitten.media_reference.id}}],
    })
  })

  await ctx.subtest('the index tracks media deletes', async () => {
    await forager.media.delete({media_reference_id: media_cartoon.media_reference.id})

    ctx.assert.search_result(forager.media.search({query: {text_search: 'screengrab'}}), {
      total: 0,
      results: [],
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: {query: 'eddy', fields: ['filepath']}}}), {
      total: 0,
      results: [],
    })

    // re-adding the same file indexes it again. This also proves the deleted index row was removed,
    // since a leftover row would collide with the new media reference id
    const media_cartoon_again = await forager.media.create(ctx.resources.media_files['ed-edd-eddy.png'], {
      title: 'Cartoon Screengrab',
    })
    ctx.assert.search_result(forager.media.search({query: {text_search: 'screengrab'}}), {
      total: 1,
      results: [{media_reference: {id: media_cartoon_again.media_reference.id}}],
    })
  })
})

test('audio media', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  await forager.media.create(ctx.resources.media_files["music_snippet.mp3"])

  const results = forager.media.search()
  ctx.assert.search_result(results, {
    results: [
      {
        media_type: 'media_file',
        media_file: {
          filepath: ctx.resources.media_files['music_snippet.mp3'],
          audio: true,
          animated: false,
          duration: 6.92,
          framerate: 0,
          checksum: '1735a26d0182589686bfe0dd9ec4d1e73d82ef7ee95edec3ad6edc9aad48e8d5',
          media_type: 'AUDIO',
        }
      }
    ]
  })
  ctx.assert.equals(results.results[0].thumbnails.results.length, 1)
})

test('gif', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_gif = await forager.media.create(ctx.resources.media_files['blink.gif'])
  ctx.assert.equals(media_gif.media_file.codec, 'gif')
  ctx.assert.equals(media_gif.media_file.media_type, 'IMAGE')
  ctx.assert.equals(media_gif.media_file.animated, true)
  ctx.assert.equals(media_gif.media_file.duration, 3.18)

  const {thumbnails} = forager.media.get({media_reference_id: media_gif.media_reference.id})
  ctx.assert.list_partial(thumbnails.results, [
    { kind: "standard", media_timestamp: 0 },
    { kind: "standard", media_timestamp: 0.16 },
    { kind: "standard", media_timestamp: 0.32 },
    { kind: "standard", media_timestamp: 0.52 },
    { kind: "standard", media_timestamp: 0.68 },
    { kind: "standard", media_timestamp: 0.84 },
    { kind: "standard", media_timestamp: 1.04 },
    { kind: "standard", media_timestamp: 1.2 },
    { kind: "standard", media_timestamp: 1.36 },
    { kind: "standard", media_timestamp: 1.56 },
    { kind: "standard", media_timestamp: 1.72 },
    { kind: "standard", media_timestamp: 1.87 },
    { kind: "standard", media_timestamp: 2.08 },
    { kind: "standard", media_timestamp: 2.24 },
    { kind: "standard", media_timestamp: 2.4 },
    { kind: "standard", media_timestamp: 2.6 },
    { kind: "standard", media_timestamp: 2.76 },
    { kind: "standard", media_timestamp: 2.92 }
  ], (a, b) => a.media_timestamp - b.media_timestamp)
})

test('media reload', async (ctx) => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_image = await forager.media.create(ctx.resources.media_files['cat_doodle.jpg'], {title: 'Cat Doodle'}, ['doodle'])
  const media_video = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'], {title: 'Cat Cronch'}, ['video'])

  await ctx.subtest('reload regenerates deleted thumbnails', async () => {
    // grab a thumbnail filepath for the image media
    const image_result = forager.media.get({media_reference_id: media_image.media_reference.id})
    const thumbnail_path = image_result.thumbnails.results[0].filepath
    ctx.assert.equals(await fs.exists(thumbnail_path), true)

    // delete the thumbnail file on disk
    await Deno.remove(thumbnail_path)
    ctx.assert.equals(await fs.exists(thumbnail_path), false)

    // reload should regenerate it
    await forager.media.reload({query: {tags: ['doodle']}})

    ctx.assert.equals(await fs.exists(thumbnail_path), true)
  })

  await ctx.subtest('reload regenerates video thumbnails', async () => {
    const video_result = forager.media.get({media_reference_id: media_video.media_reference.id})
    const thumbnail_path = video_result.thumbnails.results[0].filepath
    ctx.assert.equals(await fs.exists(thumbnail_path), true)

    await Deno.remove(thumbnail_path)
    ctx.assert.equals(await fs.exists(thumbnail_path), false)

    await forager.media.reload({query: {tags: ['video']}})

    ctx.assert.equals(await fs.exists(thumbnail_path), true)
  })

  await ctx.subtest('reload skips media series', async () => {
    const series = forager.series.create({ title: 'test series' })
    forager.series.add({
      series_id: series.media_reference.id,
      media_reference_id: media_image.media_reference.id,
      series_index: 0,
    })

    // search that includes only series - reload should skip them without error
    await forager.media.reload({query: {series: true}})
  })
})

test('media_reference updated_at', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_a = await forager.media.create(ctx.resources.media_files['koch.tif'], {title: 'Art A'}, ['tag_a'])
  await ctx.timeout(50) // stagger created_at/updated_at between media_a and media_b
  const media_b = await forager.media.create(ctx.resources.media_files['ed-edd-eddy.png'], {title: 'Art B'}, ['tag_b'])

  const original_updated_at_a = media_a.media_reference.updated_at
  const original_updated_at_b = media_b.media_reference.updated_at

  await ctx.subtest('updated_at changes on media.update', async () => {
    await ctx.timeout(50) // stagger so updated_at is distinguishable from the original
    const updated_a = forager.media.update(media_a.media_reference.id, {stars: 3})
    ctx.assert.greater_than(updated_a.media_reference.updated_at.getTime(), original_updated_at_a.getTime())

    // media_b should still have its original updated_at
    const b_result = forager.media.get({media_reference_id: media_b.media_reference.id})
    ctx.assert.equals(b_result.media_reference.updated_at.getTime(), original_updated_at_b.getTime())

    // sorting by updated_at desc should put media_a first now
    ctx.assert.search_result(forager.media.search({sort_by: 'updated_at', order: 'desc'}), {
      results: [
        {media_reference: {id: media_a.media_reference.id}},
        {media_reference: {id: media_b.media_reference.id}},
      ]
    })
  })

  await ctx.subtest('updated_at changes on media.update with tags', async () => {
    const b_before = forager.media.get({media_reference_id: media_b.media_reference.id})
    await ctx.timeout(50)
    forager.media.update(media_b.media_reference.id, {}, ['new_tag'])
    const b_after = forager.media.get({media_reference_id: media_b.media_reference.id})
    ctx.assert.greater_than(b_after.media_reference.updated_at.getTime(), b_before.media_reference.updated_at.getTime())
  })

  await ctx.subtest('updated_at does NOT change on view', async () => {
    const a_before = forager.media.get({media_reference_id: media_a.media_reference.id})
    await ctx.timeout(50)
    forager.views.start({media_reference_id: media_a.media_reference.id})
    const a_after = forager.media.get({media_reference_id: media_a.media_reference.id})
    ctx.assert.equals(a_after.media_reference.updated_at.getTime(), a_before.media_reference.updated_at.getTime())
  })

  await ctx.subtest('updated_at changes on keypoints.create', async () => {
    const media_video = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'], {title: 'Cat Video'})
    await ctx.timeout(50)
    const before = forager.media.get({media_reference_id: media_video.media_reference.id})
    await ctx.timeout(50)
    await forager.keypoints.create({
      media_reference_id: media_video.media_reference.id,
      tag: 'crunch_moment',
      start_timestamp: 5.2,
    })
    const after = forager.media.get({media_reference_id: media_video.media_reference.id})
    ctx.assert.not_equals(after.media_reference.updated_at.getTime(), before.media_reference.updated_at.getTime())
  })
})

test('series updated_at', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_a = await forager.media.create(ctx.resources.media_files['koch.tif'], {title: 'Art A'})

  await ctx.subtest('updated_at changes on series.update', async () => {
    const series = forager.series.create({media_series_name: 'My Series'})
    const before = forager.series.get({series_id: series.media_reference.id})
    await ctx.timeout(50) // stagger so updated_at is distinguishable from the original
    forager.series.update(series.media_reference.id, {stars: 3})
    const after = forager.series.get({series_id: series.media_reference.id})
    ctx.assert.greater_than(after.media_reference.updated_at.getTime(), before.media_reference.updated_at.getTime())
  })

  await ctx.subtest('updated_at changes on series.add', async () => {
    const series = forager.series.create({media_series_name: 'Another Series'})
    await ctx.timeout(50) // stagger to ensure any timestamp change would be detectable
    const before = forager.series.get({series_id: series.media_reference.id})
    await ctx.timeout(50) // stagger so updated_at is distinguishable from the read
    forager.series.add({
      series_id: series.media_reference.id,
      media_reference_id: media_a.media_reference.id,
      series_index: 0,
    })
    const after = forager.series.get({series_id: series.media_reference.id})
    ctx.assert.greater_than(after.media_reference.updated_at.getTime(), before.media_reference.updated_at.getTime())
  })
})

test('forager class', async ctx => {
  // assert that we error out when passing bad data to the forager class
  ctx.assert.throws(() => new Forager({foo: 'bar'} as any))
})

test('media delete removes all related records', async ctx => {
  using forager = new Forager(ctx.get_test_config())
  forager.init()

  const media_cronch = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'], {title: 'Cronch'}, ['cat'], {editor: 'test-editor'})
  forager.media.update(media_cronch.media_reference.id, {stars: 3}, {add: ['funny']}, {editor: 'test-editor'})
  await forager.keypoints.create({media_reference_id: media_cronch.media_reference.id, tag: 'bite', start_timestamp: 1})
  forager.views.start({media_reference_id: media_cronch.media_reference.id})
  const series = forager.series.create({title: 'test series'})
  forager.series.add({series_id: series.media_reference.id, media_reference_id: media_cronch.media_reference.id})

  await forager.media.delete({filepath: ctx.resources.media_files['cat_cronch.mp4']})

  ctx.assert.search_result(forager.media.search({query: {media_type: 'VIDEO'}}), {total: 0})
  ctx.assert.throws(() => forager.media.get({media_reference_id: media_cronch.media_reference.id}), errors.NotFoundError)
  ctx.assert.equals(forager.series.get({series_id: series.media_reference.id}).media_reference.media_series_length, 0)
  ctx.assert.equals(await fs.exists(media_cronch.media_file.thumbnail_directory_path), false)
  // the series still holds the tags merged in from its item, so they are only decremented
  ctx.assert.tag_search_result(forager.tag.search(), {
    total: 3,
    results: [
      {name: 'bite', media_reference_count: 1},
      {name: 'funny', media_reference_count: 1},
      {name: 'cat', media_reference_count: 1},
    ]
  })

  // tags.auto_cleanup removes tags that are no longer referenced by anything
  const media_doodle = await forager.media.create(ctx.resources.media_files['cat_doodle.jpg'], {}, ['doodle'])
  await forager.media.delete({media_reference_id: media_doodle.media_reference.id})
  ctx.assert.tag_search_result(forager.tag.search(), {total: 3})

  // the file can be re-added after it is deleted
  const recreated = await forager.media.create(ctx.resources.media_files['cat_cronch.mp4'])
  ctx.assert.equals(recreated.edit_log?.length, 0)
})
