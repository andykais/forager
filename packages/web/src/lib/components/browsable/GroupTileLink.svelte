<script lang="ts">
  import SearchLink from '$lib/components/browsable/SearchLink.svelte'
  import type { BrowsableController } from '$lib/base_controller.ts'
  import * as contexts from '$lib/contexts/index.ts'
  import type { MediaGroupRune } from '$lib/runes/index.ts'

  interface Props {
    result: MediaGroupRune
  }

  let { result }: Props = $props()
  const { queryparams } = contexts.controller.get<BrowsableController>().runes
</script>

<SearchLink
  class="hover:text-green-500 hover:bg-gray-700 px-2 rounded-sm"
  title="Search within this group"
  params={queryparams.merge({
    mode: 'media',
    tags: `${queryparams.current.group_by ?? ''}:${result.group_metadata.value}`,
  })}
>{result.group_metadata.value}</SearchLink>
