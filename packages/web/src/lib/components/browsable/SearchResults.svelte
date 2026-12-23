<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { BrowsableController } from '$lib/base_controller.ts'
  import * as contexts from '$lib/contexts/index.ts'
  import { MediaFileRune, MediaSeriesRune, MediaGroupRune, type MediaViewRune } from '$lib/runes/index.ts'
  import * as theme from '$lib/theme.ts'
  import { focusable, scrollable } from '$lib/actions/mod.ts'
  import Icon from '$lib/components/Icon.svelte'
  import * as icons from '$lib/icons/mod.ts'

  interface Props {
    /**
     * Optional per-tile footer, rendered under each tile with the tile's rune.
     * Routes supply their own footer (e.g. a "View series" link on `/browse`,
     * a `#index` label on `/series/<id>`), keeping this component route-agnostic.
     */
    tile_footer?: Snippet<[MediaViewRune]>
  }

  let { tile_footer }: Props = $props()
  const controller = contexts.controller.get<BrowsableController>()
  const { settings, media_selections, media_list } = controller.runes

  const icon_size = 14
  const icon_color = theme.colors.green[200]

  function human_readable_duration(seconds: number) {
    if (seconds < 100) {
      return `${seconds.toFixed(1)}s`
    }
    const minutes = seconds / 60
    if (minutes < 60) {
      return `${minutes.toFixed(1)}m`
    }
    const hours = minutes / 60
    return `${hours.toFixed(2)}h`
  }
</script>

<style>
  .container-masonry {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(var(--thumbnail-size), 1fr));
    justify-items: center;
  }

  .container-media-tile {
    display: grid;
    gap: 5px;
    grid-template-rows: 1fr max-content max-content;
    height: 100%;
    width: 100%;
    align-items: center;
  }
</style>



<div class="container-masonry p-4" style="--thumbnail-size: {settings.ui.media_list.thumbnail_size}px">
  {#each media_list.results as result, result_index}
    <div>
      <div
        type="button"
        class="inline-flex items-center justify-center p-1
               outline-none"
        use:scrollable={media_selections.current_selection.result_index === result_index}
      >
        <div
          class="container-media-tile"
          style="width:{settings.ui.media_list.thumbnail_size}px"
        >
          <div
            class="flex justify-center items-center overflow-hidden focus:outline-none"
            style="width:{settings.ui.media_list.thumbnail_size}px; height: {settings.ui.media_list.thumbnail_size}px"
            onkeydown={(e) => {
              if (e.key === 'Enter') {
                media_selections.set_current_selection(result, result_index)
              }
            }}
            role="button"
            tabindex="0"
            use:focusable={!media_selections.current_selection.show && media_selections.current_selection.result_index === result_index}
            onclick={(e) => media_selections.set_current_selection(result, result_index)}
          >
            {#if settings.ui.media_list.thumbnail_shape === 'original'}
              <img
                class={[
                  "shadow shadow-gray-700 rounded-md hover:shadow-slate-400 hover:border-slate-400 hover:border hover:border-2",
                  result.img_fit_classes(),
                  result_index !== media_selections.current_selection.result_index
                    && "shadow-slate-900 shadow-green-300",
                  result_index === media_selections.current_selection.result_index
                    && "hover:border-slate-400 border-green-300 border border-2 hover:shadow-slate-400 shadow-green-300",
                ]}
                src={result.preview_thumbnail}
                alt="Thumbnail for {result.media_reference?.title ?? 'media'}" />
            {:else}
              <img
                class={[
                  "w-full h-full object-cover shadow shadow-gray-700 rounded-md hover:shadow-slate-400 hover:border-slate-400 hover:border hover:border-2",
                  result.img_fit_classes(),
                  result_index !== media_selections.current_selection.result_index
                    && "hover:shadow-slate-400 shadow-slate-900 shadow-green-300",
                  result_index === media_selections.current_selection.result_index
                    && "hover:border-slate-400 border-green-300 border border-2 hover:shadow-slate-400 shadow-green-300",
                ]}
                src={result.preview_thumbnail}
                alt="Thumbnail for {result.media_reference?.title ?? 'media'}" />
            {/if}
          </div>

          <!-- info chips -->
          <div class="flex text-xs text-gray-400 justify-between p-0.5">
            {#if result instanceof MediaFileRune}
              {#if result.media_file.media_type === 'VIDEO'}
                <span class="flex">
                  <Icon data={icons.PlayCircle} fill={icon_color} stroke="none" size={icon_size} />
                  {#if result.media_file.audio}
                    <Icon data={icons.Music} fill={icon_color} stroke="none" size={icon_size} />
                  {/if}
                </span>
                <span>{human_readable_duration(result.media_file.duration)}</span>
              {:else if result.media_file.media_type === 'IMAGE' && result.media_file.content_type === 'image/gif'}
                <Icon data={icons.Gif} fill={icon_color} stroke="none" size={icon_size} />
              {:else if result.media_file.media_type === 'IMAGE'}
                <Icon data={icons.Photo} fill={icon_color} stroke="none" size={icon_size} />
              {:else if result.media_file.media_type === 'AUDIO'}
                <Icon data={icons.Music} fill={icon_color} stroke="none" size={icon_size} />
              {:else}
                unknown media type {result.media_file.media_type}
              {/if}
            {:else if result instanceof MediaSeriesRune}
              <Icon data={icons.Copy} fill={icon_color} stroke="none" size={icon_size} />
              <span>({result.media_reference.media_series_length})</span>
            {:else if result instanceof MediaGroupRune}
              <Icon data={icons.Copy} fill={icon_color} stroke="none" size={icon_size} />
              <span>{result.group_metadata.count}</span>
            {/if}
          </div>

          {#if tile_footer}
            <div class="flex text-xs justify-center p-0.5">
              {@render tile_footer(result)}
            </div>
          {/if}
        </div>
      </div>
    </div>
  {/each}
</div>
{#if media_list.loading}
  Loading...
{/if}
