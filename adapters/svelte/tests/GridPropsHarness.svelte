<script lang="ts">
    import type { Grid } from "@omnigrid/core";
    import type { SvelteGridOptions } from "../src/types.js";
    import OmniGrid from "../src/OmniGrid.svelte";

    interface Row {
        id: string;
        name: string;
    }

    interface Props {
        initialOptions: Omit<SvelteGridOptions<Row>, "onGridReady">;
        onGridReady: (grid: Grid<Row>) => void;
    }

    let { initialOptions, onGridReady }: Props = $props();
    // The test harness seeds a separate mutable options object from its initial props.
    // svelte-ignore state_referenced_locally
    let options: Omit<SvelteGridOptions<Row>, "onGridReady"> = $state.raw(initialOptions);

    function replaceData(): void {
        options = {
            ...options,
            data: [
                { id: "1", name: "Ada" },
                { id: "2", name: "Grace" },
            ],
        };
    }
</script>

<button type="button" onclick={replaceData}>Replace data</button>
<OmniGrid {options} onGridReady={onGridReady} />
