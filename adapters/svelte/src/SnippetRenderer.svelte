<script lang="ts" generics="TParams">
    import type { Snippet } from "svelte";

    interface Props<T> {
        version: number;
        getSnippet: () => Snippet<[T]>;
        getParams: () => T;
    }

    let { version, getSnippet, getParams }: Props<TParams> = $props();
    let renderState: { version: number; snippet: Snippet<[TParams]>; params: TParams } = $derived.by(() => ({
        version,
        snippet: getSnippet(),
        params: getParams(),
    }));
</script>

{@render renderState.snippet(renderState.params)}
