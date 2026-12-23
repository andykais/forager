<script lang="ts">
  import type { Snippet } from 'svelte'
  import Header from '$lib/components/Header.svelte'
  import SearchParams from '$lib/components/browsable/SearchParams.svelte'
  import MediaDetails from '$lib/components/browsable/MediaDetails.svelte'
  import MediaView from '$lib/components/browsable/MediaView.svelte'
  import MediaList from '$lib/components/browsable/MediaList.svelte'
  import Footer from '$lib/components/browsable/Footer.svelte'
  import type { BrowsableController } from '$lib/base_controller.ts'
  import * as contexts from '$lib/contexts/index.ts'
  import type { MediaViewRune } from '$lib/runes/index.ts'

  interface Props {
    title: string
    /** Optional per-tile footer (e.g. "View series" link, `#index` label). */
    tile_footer?: Snippet<[MediaViewRune]>
  }

  let { title, tile_footer }: Props = $props()
  const controller = contexts.controller.get<BrowsableController>()
  const { dimensions } = controller.runes
</script>

<div class="h-dvh">
  <Header {title} bind:height={dimensions.heights.header}>
    <SearchParams />
  </Header>
  <div class="grid grid-cols-[auto_1fr]">
    <MediaDetails />
    <div class="relative">
      <MediaView />
      <MediaList {tile_footer} />
    </div>
  </div>
  <Footer bind:height={dimensions.heights.footer} />
</div>

<svelte:window
  on:keydown|capture={controller.keybinds.handler}
  bind:innerHeight={dimensions.heights.screen}
/>
