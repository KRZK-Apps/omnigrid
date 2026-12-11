<script lang="ts">
    import type { GridOptions } from "@omnigrid/core";
    import type { UseGridResult } from "../src/useGrid.svelte.js";
    import { useGrid } from "../src/useGrid.svelte.js";

    interface Row {
        id: string;
        name: string;
    }

    interface Props {
        options: GridOptions<Row>;
        onGrid: (controller: UseGridResult<Row>) => void;
    }

    let { options, onGrid }: Props = $props();
    // The grid options define one core instance for the lifetime of this harness.
    // svelte-ignore state_referenced_locally
    const controller = useGrid(options);

    $effect(() => {
        onGrid(controller);
    });
</script>

<output>{controller.state.data.length}</output>
