<script lang="ts">
    import type { Grid } from "@omnigrid/core";
    import OmniGrid from "../src/OmniGrid.svelte";

    interface Row {
        id: number;
        left: string;
        centerA: string;
        centerB: string;
        centerC: string;
        centerD: string;
        right: string;
    }

    interface Props {
        onGridReady: (grid: Grid<Row>) => void;
    }

    let { onGridReady }: Props = $props();
    const data: Row[] = Array.from({ length: 100 }, (_value: undefined, index: number) => ({
        id: index,
        left: `Left ${index}`,
        centerA: `Center A ${index}`,
        centerB: `Center B ${index}`,
        centerC: `Center C ${index}`,
        centerD: `Center D ${index}`,
        right: `Right ${index}`,
    }));
</script>

<OmniGrid
    options={{
        columns: [
            { id: "left", field: "left", header: "Left", pinned: "left", width: 120 },
            { id: "centerA", field: "centerA", header: "Center A", width: 160 },
            { id: "centerB", field: "centerB", header: "Center B", width: 160 },
            { id: "centerC", field: "centerC", header: "Center C", width: 160 },
            { id: "centerD", field: "centerD", header: "Center D", width: 160 },
            { id: "right", field: "right", header: "Right", pinned: "right", width: 120 },
        ],
        data,
        getRowId: (row: Row) => row.id,
        rowClassRules: {
            "omnigrid-row-selected": (params) => params.id === 0,
        },
    }}
    {onGridReady}
/>
