import * as cliffy from '@cliffy/command'
import * as web from '@forager/web'
import * as path from '@std/path'
import { ForagerMcpServer, HTTP_PATH, type ToolName } from '@forager/mcp'
import deno_json from '../deno.json' with { type: "json" };
import { errors, type MediaFileResponse } from '@forager/core'
import { ForagerHelpers } from './helpers.ts'

const LOG_LEVEL_TYPE = new cliffy.EnumType(["DEBUG", "INFO", "ERROR", 'SILENT']);
const MEDIA_TYPE_TYPE = new cliffy.EnumType(['image', 'video', 'audio']);

const MEDIA_TYPE_TO_CORE = {
  image: 'IMAGE',
  video: 'VIDEO',
  audio: 'AUDIO',
} as const;


const cli = new cliffy.Command()
  .name("forager")
  .action(async function() {
    // show the help message by default
    this.showHelp()
  })
  .description("A command line interface to Forager")
  .version(deno_json.version)
  .option('--config=<config>', 'The path to a config file. If not specified, forager will look in the default config directory', {global: true})
  .type("log-level", LOG_LEVEL_TYPE)
  .option('-l, --log-level <level:log-level>', 'The log level forager will output.', { global: true })
  .option('--json', 'Silence logs and print structured json after a command completes', { global: true })
  .option('-q, --quiet', 'Shorthand for --log-level=SILENT', { global: true })

  .command('init', 'set up a forager config file and initialize a the database')
    .option('--no-prompt', 'Initialize confg file with default values, ignoring prompts')
    .action(async opts => {
      const forager_helpers = new ForagerHelpers(opts)
      const forager = await forager_helpers.launch_forager()
      const server = new web.Server({
        asset_folder: forager_helpers.config.web.asset_folder,
        port: forager_helpers.config.web.port,
        logger: forager_helpers.config.web.logger,
        kit: {
          env: {
            FORAGER_INSTANCE: forager as any,
            FORAGER_CONFIG: forager_helpers.config as any,
          }
        }
      })
      await server.init()
    })

  .command('search', 'search for media in the forager database')
    .type('media-type', MEDIA_TYPE_TYPE)
    .option('--tags=<tags>', 'A comma separated list of tags to search with')
    .option('--filepath=<filepath>', 'A globpath to search for media files in the file system')
    .option('--media-reference-id=<media_reference_id:number>', 'A forager database media reference id')
    .option('--media-type=<media_type:media-type>', 'Restrict to a single media file kind (image, video, audio)')
    .option('--limit=<limit:integer>', 'The maximum number of results to return')
    .action(async opts => {
      const forager_helpers = new ForagerHelpers(opts)
      const forager = await forager_helpers.launch_forager()
      const result = forager.media.search({
        query: {
          media_reference_id: opts.mediaReferenceId,
          filepath: opts.filepath,
          tags: opts.tags?.split(','),
          media_type: opts.mediaType ? MEDIA_TYPE_TO_CORE[opts.mediaType] : undefined,
        },
        limit: opts.limit,
      })
      forager_helpers.print_output(result)
    })

  .command('discover <globpath>', 'add media to the forager database with a provided file glob')
    .option('--tags=<tags>', 'A comma separated list of tags to set on media')
    .option('--exts=<extensions>', 'A comma separated list of file extensions to look for')
    .action(async (opts, globpath) => {
      const forager_helpers = new ForagerHelpers(opts)
      const forager = await forager_helpers.launch_forager()
      const extensions = opts.exts?.split(',')
      if (opts.tags) {
        throw new Error('unimplemented')
      }
      const discover_output = await forager.filesystem.discover({ path: globpath, extensions, })
      globpath = globpath.includes('*')
        ? globpath
        : globpath + '*'
      const ingest_output = await forager.ingest.start({ query: {path: globpath, extensions }})
      forager_helpers.print_output({
        discover_output,
        ingest_output
      })
    })

  .command('create <filepath>', 'add a file to the forager database')
    .option('--title=<title>', 'The title of a piece of media')
    .option('--tags=<tags>', 'A comma separated list of tags to create media with')
    .action(async (opts, filepath) => {
      const forager_helpers = new ForagerHelpers(opts)
      const forager = await forager_helpers.launch_forager()
      const tags = opts.tags?.split(',')
      const result = await forager.media.create(filepath, {
        title: opts.title,
      }, tags)
      forager_helpers.print_output(result)
    })

  .command('delete', 'delete media from the forager database. Accepts the same filters as the search command.')
    .type('media-type', MEDIA_TYPE_TYPE)
    .option('--tags=<tags>', 'A comma separated list of tags. Matches media that have all of these tags')
    .option('--filepath=<filepath>', 'A globpath to match media files in the file system')
    .option('--media-reference-id=<media_reference_id:number>', 'Match media based on a MediaReference::id')
    .option('--media-type=<media_type:media-type>', 'Restrict to a single media file kind (image, video, audio)')
    .option('--limit=<limit:integer>', 'The maximum number of media to delete')
    .option('-y, --yes', 'Skip the confirmation prompt when deleting more than one media file')
    .action(async (opts) => {
      if (!opts.tags && !opts.filepath && opts.mediaReferenceId === undefined && !opts.mediaType) {
        throw new cliffy.ValidationError('At least one of --tags, --filepath, --media-reference-id or --media-type is required')
      }
      const forager_helpers = new ForagerHelpers(opts)
      const forager = await forager_helpers.launch_forager()
      const search_result = forager.media.search({
        query: {
          media_reference_id: opts.mediaReferenceId,
          filepath: opts.filepath,
          tags: opts.tags?.split(','),
          media_type: opts.mediaType ? MEDIA_TYPE_TO_CORE[opts.mediaType] : undefined,
        },
        // search has a default limit, so we explicitly ask for every match unless --limit is given
        limit: opts.limit ?? -1,
        thumbnail_limit: 0,
      })

      if (search_result.results.length === 0) {
        throw new errors.BadInputError('No media matched the delete filters')
      }

      const media_files: MediaFileResponse[] = []
      for (const result of search_result.results) {
        if (result.media_type !== 'media_file') {
          throw new errors.BadInputError(`Media series "${result.media_reference.media_series_name}" (media reference id ${result.media_reference.id}) matched the delete filters, but deleting media series is not supported. Use --media-type to restrict the delete to media files.`)
        }
        media_files.push(result)
      }

      if (media_files.length > 1 && !opts.yes) {
        const preview = media_files.map(media => `  ${media.media_file.filepath}`).join('\n')
        const confirmed = confirm(`${preview}\nDelete these ${media_files.length} media files from the forager database?`)
        if (!confirmed) {
          console.error('Aborting.')
          Deno.exit(1)
        }
      }

      const deleted: {media_reference_id: number; filepath: string}[] = []
      for (const media of media_files) {
        await forager.media.delete({media_reference_id: media.media_reference.id})
        deleted.push({media_reference_id: media.media_reference.id, filepath: media.media_file.filepath})
      }
      forager_helpers.print_output({total: deleted.length, deleted})
    })

  .command('gui', 'launch the forager graphical web interface')
    .option('--port=<port:number>', 'The port the web app will be hosted from')
    .action(async (opts) => {
      const forager_helpers = new ForagerHelpers(opts)
      const forager = await forager_helpers.launch_forager()
      const server = new web.Server({
        asset_folder: forager_helpers.config.web.asset_folder,
        port: forager_helpers.config.web.port,
        logger: forager_helpers.config.web.logger,
        kit: {
          env: {
            FORAGER_INSTANCE: forager as any,
            FORAGER_CONFIG: forager_helpers.config as any,
          }
        }
      })
      await server.init()
      await server.start()
    })

  .command('mcp', 'launch a model context protocol (mcp) server over http')
    .option('--hostname=<hostname>', 'The interface the server listens on. Use 0.0.0.0 to accept connections from containers. Overrides mcp.http.hostname in the config file')
    .option('--port=<port:number>', 'The port the server listens on. Overrides mcp.http.port in the config file')
    .option('--editor=<editor>', 'The editor recorded on every write made through the mcp server. Required here or as mcp.editor in the config file')
    .option('--tools=<tools>', 'A comma separated whitelist of tools the mcp server exposes. Overrides mcp.tools in the config file')
    .option('--log-file=<log_file>', 'A json lines audit log recording every mcp interaction. Overrides mcp.log.filepath in the config file. Defaults to <config dir>/logs/mcp.jsonl')
    .action(async (opts) => {
      const forager_helpers = new ForagerHelpers(opts)
      const forager = await forager_helpers.launch_forager()
      const mcp_config = forager_helpers.config.mcp
      const default_log_filepath = path.join(path.dirname(path.resolve(forager_helpers.config_filepath)), 'logs', 'mcp.jsonl')
      const server = new ForagerMcpServer({
        forager,
        version: deno_json.version,
        config: {
          ...mcp_config,
          editor: opts.editor ?? mcp_config?.editor,
          tools: opts.tools?.split(',') as ToolName[] | undefined ?? mcp_config?.tools,
          http: {
            hostname: opts.hostname ?? mcp_config?.http.hostname,
            port: opts.port ?? mcp_config?.http.port,
          },
          log: {filepath: opts.logFile ?? mcp_config?.log.filepath ?? default_log_filepath},
        },
      })

      const shutdown = async () => {
        await server.close()
        forager.close()
        Deno.exit(0)
      }
      Deno.addSignalListener('SIGINT', shutdown)
      if (Deno.build.os !== 'windows') {
        Deno.addSignalListener('SIGTERM', shutdown)
      }

      const address = server.start()
      console.log(`forager mcp server listening on http://${address.hostname}:${address.port}${HTTP_PATH}`)
    })

await cli.parse()
