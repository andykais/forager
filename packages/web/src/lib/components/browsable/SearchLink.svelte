<script lang="ts">
  import type { BrowsableController } from '$lib/base_controller.ts'
  import * as contexts from '$lib/contexts/index.ts'
  import type { SvelteHTMLElements, ClassValue } from 'svelte/elements'

  interface Props {
    params: BrowsableController['runes']['queryparams']['DEFAULTS']
    class?: ClassValue
    title?: string
    children: SvelteHTMLElements['div']['children']
  }
  let { params, children, ...props }: Props = $props()
  const { queryparams } = contexts.controller.get<BrowsableController>().runes
</script>

<a
  class={props.class}
  title={props.title}
  href={queryparams.serialize(params)}
  onclick={async (e) => {
    if (e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    await queryparams.goto(params)
  }}
>
  {@render children?.()}
</a>
