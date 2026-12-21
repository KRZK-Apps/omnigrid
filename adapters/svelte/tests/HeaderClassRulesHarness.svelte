<script lang="ts">
    import { OmniGrid } from "../src/index.js";
    import type { ColumnDef } from "@omnigrid/core";

    interface Row {
        id: string;
        name: string;
        amount: number;
    }

    let highlightNumeric = $state(false);
    const columns: ColumnDef<Row>[] = [
        { id: "name", field: "name", header: "Name", width: 220 },
        { id: "amount", field: "amount", header: "Amount", width: 120, align: "right" },
    ];
    const data: Row[] = [{ id: "1", name: "Ada", amount: 10 }];
    const defaultColumnDef = $derived.by(() => {
        const shouldHighlightNumeric: boolean = highlightNumeric;
        return {
            headerClassRules: {
                "numeric-highlight": ({ column }: { column: { align?: string } }) =>
                    shouldHighlightNumeric && column.align === "right",
            },
        };
    });

    function toggleHighlight(): void {
        highlightNumeric = !highlightNumeric;
    }
</script>

<button type="button" onclick={toggleHighlight}>Toggle numeric highlight</button>
<OmniGrid {columns} {data} {defaultColumnDef} height={320} />
