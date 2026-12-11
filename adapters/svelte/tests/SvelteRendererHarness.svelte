<script lang="ts">
    import type { ColumnDef, Grid } from "@omnigrid/core";
    import type { CellRenderParams } from "@omnigrid/core";
    import OmniGrid from "../src/OmniGrid.svelte";
    import SnippetCell from "./SnippetCell.svelte";

    interface Row {
        id: number;
        name: string;
    }

    interface Props {
        onGridReady: (grid: Grid<Row>) => void;
    }

    let { onGridReady }: Props = $props();
    const data: Row[] = Array.from({ length: 100_000 }, (_value: undefined, index: number) => ({
        id: index,
        name: `Row ${index}`,
    }));
</script>

{#snippet cellContent(params: CellRenderParams<Row>)}
    <SnippetCell name={params.data.name} index={params.index} />
{/snippet}

{#snippet headerContent(column: ColumnDef<Row>)}
    <span>Custom {column.header}</span>
{/snippet}

<OmniGrid
    options={{
        columns: [
            {
                id: "name",
                field: "name",
                header: "Name",
                width: 220,
                cellRenderer: (_params: CellRenderParams<Row>) => cellContent,
                headerRenderer: (_column: ColumnDef<Row>) => headerContent,
            },
        ],
        data,
        getRowId: (row: Row) => row.id,
    }}
    {onGridReady}
/>
