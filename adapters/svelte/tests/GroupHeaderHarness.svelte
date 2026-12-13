<script lang="ts">
    import type { ColumnDef, Grid } from "@omnigrid/core";
    import OmniGrid from "../src/OmniGrid.svelte";

    interface Row {
        id: string;
        solo: string;
        first: string;
        second: string;
    }

    interface Props {
        onGridReady: (grid: Grid<Row>) => void;
    }

    let { onGridReady }: Props = $props();
    const data: Row[] = [{ id: "1", solo: "Standalone", first: "A", second: "B" }];
</script>

{#snippet groupContent(group: ColumnDef<Row>)}
    <span>Group: {group.header}</span>
{/snippet}

<OmniGrid
    options={{
        columns: [
            { id: "solo", field: "solo", header: "Solo", width: 120, pinned: "right" },
            {
                id: "outer",
                header: "Outer",
                headerRenderer: (_group: ColumnDef<Row>) => groupContent,
                headerClass: "outer-group-header",
                children: [
                    { id: "first", field: "first", header: "First", width: 120 },
                    {
                        id: "inner",
                        header: "Inner",
                        children: [{ id: "second", field: "second", header: "Second", width: 120 }],
                    },
                ],
            },
        ],
        data,
        getRowId: (row: Row) => row.id,
    }}
    {onGridReady}
/>
