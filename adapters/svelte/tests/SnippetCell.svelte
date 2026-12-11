<script lang="ts">
    import { onMount } from "svelte";
    import { snippetCellLifecycle } from "./snippetCellLifecycle.js";

    interface Props {
        name: string;
        index: number;
    }

    let { name, index }: Props = $props();

    onMount(() => {
        snippetCellLifecycle.mounted += 1;
    });
</script>

<strong>{name} ({index})</strong>
