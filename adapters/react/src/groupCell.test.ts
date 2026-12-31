import { type ReactNode, isValidElement } from "react";

import {
    type ColumnLeafDef,
    type GridApi,
    type GroupRowNode,
    IconRegistry,
    type SlotRenderContext,
} from "@omnigrid/core";
import { describe, expect, it } from "vitest";

import { getCollapsedGroupDisplay, getTreeDataLeafIndent, renderGroupCellContent, renderGroupCellPlaceholder } from "./groupCell";
import type { ReactColumnLeafDef, ReactTotalCellRenderParams } from "./reactColumnDef";
import type { ContentBridge, PooledCellRenderInfo } from "./types";

interface Row {
    sector: string;
    cargoCategory: string;
    licenseStatus: string;
}

const groupBy: string[] = ["sector", "cargoCategory", "licenseStatus"];
const collapsedRow: { collapsedGroup: { field: string; key: string; level: number } } = {
    collapsedGroup: { field: "licenseStatus", key: "Licensed", level: 2 },
};

describe("getCollapsedGroupDisplay", () => {
    it("uses the single group column regardless of showGroupValues", () => {
        const groupColumn: ColumnLeafDef<Row> = { id: "sector", field: "sector" };
        const nestedColumn: ColumnLeafDef<Row> = { id: "licenseStatus", field: "licenseStatus" };

        expect(getCollapsedGroupDisplay(collapsedRow, groupColumn, groupBy, "single")).toEqual({
            value: "Licensed",
            level: 2,
        });

        expect(getCollapsedGroupDisplay(collapsedRow, nestedColumn, groupBy, "single")).toBeUndefined();
    });

    it("uses the matching group-level column in perLevel mode", () => {
        const groupColumn: ColumnLeafDef<Row> = { id: "licenseStatus", field: "licenseStatus" };
        const otherGroupColumn: ColumnLeafDef<Row> = { id: "sector", field: "sector" };

        expect(getCollapsedGroupDisplay(collapsedRow, groupColumn, groupBy, "perLevel")).toEqual({
            value: "Licensed",
            level: 2,
        });
        expect(getCollapsedGroupDisplay(collapsedRow, otherGroupColumn, groupBy, "perLevel")).toBeUndefined();
    });

    it("leaves regular rows to normal cell rendering", () => {
        const groupColumn: ColumnLeafDef<Row> = { id: "sector", field: "sector" };

        expect(getCollapsedGroupDisplay({ sector: "Europe" }, groupColumn, groupBy, "single")).toBeUndefined();
    });

    it("toggles a group from its accessible chevron button", () => {
        const toggleGroup: (groupId: string) => void = vi.fn();
        const icons: IconRegistry<Row> = new IconRegistry<Row>();
        const grid: GridApi<Row> = {
            getState: () => ({ groupBy: ["sector"], groupColumnMode: "single", showChildCount: false }),
            methods: { toggleGroup },
            icons,
        } as unknown as GridApi<Row>;
        const bridge: ContentBridge<Row> = {
            registry: {},
            context: () => ({ api: { icons } }) as unknown as SlotRenderContext<Row>,
        };
        const group: GroupRowNode<Row> = {
            type: "group",
            id: "__root__/sector:Europe",
            field: "sector",
            key: "Europe",
            level: 0,
            expanded: true,
            childrenCount: 1,
            aggregations: {},
            children: [],
        };
        const info: PooledCellRenderInfo<Row> = {
            data: group as unknown as Row,
            column: { id: "sector", field: "sector" },
            columnIndex: 0,
            rowId: group.id,
            rowIndex: 0,
            colSpan: 1,
        };
        const content: ReactNode | undefined = renderGroupCellContent(info, bridge, grid);

        expect(isValidElement(content)).toBe(true);
        if (!isValidElement(content)) return;
        const children: ReactNode[] = (content.props as { children: ReactNode[] }).children;
        const toggleButton: ReactNode = children[0];
        const groupLabel: ReactNode = children[1];

        expect(isValidElement(toggleButton)).toBe(true);
        if (!isValidElement(toggleButton)) return;
        expect(isValidElement(groupLabel)).toBe(true);
        if (!isValidElement(groupLabel)) return;
        expect((groupLabel.props as { className: string }).className).toContain("omnigrid-cell-truncated");
        const onClick = (toggleButton.props as { onClick: (event: { stopPropagation: () => void }) => void }).onClick;
        const stopPropagation = vi.fn();

        onClick({ stopPropagation });

        expect(stopPropagation).toHaveBeenCalledOnce();
        expect(toggleGroup).toHaveBeenCalledWith(group.id);
    });
});

describe("expanded-group subtotal aggregation display", () => {
    it("hides expanded group inline aggregates when the subtotal row owns the values", () => {
        const group: GroupRowNode<Row> = {
            type: "group",
            id: "__root__/sector:Europe",
            field: "sector",
            key: "Europe",
            level: 0,
            expanded: true,
            childrenCount: 1,
            aggregations: { riskFactor: 4.5 },
            suppressAggregations: true,
            children: [],
        };
        const grid: GridApi<Row> = {
            getState: () => ({ groupBy: ["sector"], groupColumnMode: "single" }),
            methods: {},
        } as unknown as GridApi<Row>;
        const bridge: ContentBridge<Row> = { registry: {}, context: () => ({}) as SlotRenderContext<Row> };
        const info: PooledCellRenderInfo<Row> = {
            data: group as unknown as Row,
            column: { id: "riskFactor" },
            columnIndex: 1,
            rowId: group.id,
            rowIndex: 0,
            colSpan: 1,
        };

        expect(renderGroupCellContent(info, bridge, grid)).toBe("");
        expect(renderGroupCellPlaceholder(info, grid)).toBe("");
        expect(renderGroupCellContent({ ...info, data: { ...group, suppressAggregations: undefined } as unknown as Row }, bridge, grid)).toBe(
            "4.5",
        );
    });

    it("uses the regular column renderer for total rows by default", () => {
        const cellRenderer = vi.fn((params: CellRenderParams<Row>): ReactNode => `Risk ${String(params.value)}`);
        const groupTotal: GroupRowNode<Row> = {
            type: "group",
            id: "__omnigrid_total__:group:__root__/sector:Europe",
            field: "sector",
            key: "Europe",
            level: 0,
            expanded: false,
            childrenCount: 1,
            aggregations: { riskFactor: 4.5 },
            children: [],
            totalKind: "group",
            totalGroupId: "__root__/sector:Europe",
            totalLabel: "Sub Total (Europe)",
        };
        const grid: GridApi<Row> = {
            getState: () => ({ groupBy: ["sector"], groupColumnMode: "single" }),
            methods: {},
        } as unknown as GridApi<Row>;
        const bridge: ContentBridge<Row> = { registry: {}, context: () => ({}) as SlotRenderContext<Row> };
        const info: PooledCellRenderInfo<Row> = {
            data: groupTotal as unknown as Row,
            column: { id: "riskFactor", cellRenderer },
            columnIndex: 1,
            rowId: groupTotal.id,
            rowIndex: 4,
            colSpan: 1,
        };

        expect(renderGroupCellContent(info, bridge, grid)).toBe("Risk 4.5");
        expect(cellRenderer).toHaveBeenCalledWith({
            value: 4.5,
            data: undefined,
            column: info.column,
            id: groupTotal.id,
            index: 4,
        });
    });

    it("allows a per-column total renderer override without changing data-row rendering", () => {
        const cellRenderer = vi.fn((params: CellRenderParams<Row>): ReactNode => `Risk ${String(params.value)}`);
        const totalCellRenderer = vi.fn((params: ReactTotalCellRenderParams<Row>): ReactNode => `Average ${String(params.value)}`);
        const grandTotal: GroupRowNode<Row> = {
            type: "group",
            id: "__omnigrid_total__:grand",
            field: "sector",
            key: "Total",
            level: 0,
            expanded: false,
            childrenCount: 1,
            aggregations: { riskFactor: 4.5 },
            children: [],
            totalKind: "grand",
            totalLabel: "Total:",
        };
        const column: ReactColumnLeafDef<Row> = {
            id: "riskFactor",
            cellRenderer,
            totalCellRenderer,
        };
        const grid: GridApi<Row> = {
            getState: () => ({ groupBy: ["sector"], groupColumnMode: "single" }),
            methods: {},
        } as unknown as GridApi<Row>;
        const bridge: ContentBridge<Row> = { registry: {}, context: () => ({}) as SlotRenderContext<Row> };
        const info: PooledCellRenderInfo<Row> = {
            data: grandTotal as unknown as Row,
            column,
            columnIndex: 1,
            rowId: grandTotal.id,
            rowIndex: 5,
            colSpan: 1,
        };

        expect(renderGroupCellContent(info, bridge, grid)).toBe("Average 4.5");
        expect(totalCellRenderer).toHaveBeenCalledWith({
            value: 4.5,
            column,
            id: grandTotal.id,
            index: 5,
            row: grandTotal,
            totalKind: "grand",
        });
        expect(cellRenderer).not.toHaveBeenCalled();
        expect(renderGroupCellPlaceholder(info, grid)).toBeUndefined();
    });

    it("renders per-level grand totals at the top level and subtotals in their own grouping columns", () => {
        const grandTotal: GroupRowNode<Row> = {
            type: "group",
            id: "__omnigrid_total__:grand",
            field: "sector",
            key: "Total",
            level: 0,
            expanded: false,
            childrenCount: 1,
            aggregations: {},
            children: [],
            totalKind: "grand",
            totalLabel: "Total:",
        };
        const groupTotal: GroupRowNode<Row> = {
            ...grandTotal,
            id: "__omnigrid_total__:group:sector:Europe",
            key: "Europe",
            level: 1,
            totalKind: "group",
            totalLabel: "Sub Total (Europe)",
        };
        const grid: GridApi<Row> = {
            getState: () => ({ groupBy: ["sector", "cargoCategory"], groupColumnMode: "perLevel" }),
            methods: {},
        } as unknown as GridApi<Row>;
        const bridge: ContentBridge<Row> = { registry: {}, context: () => ({}) as SlotRenderContext<Row> };
        const topLevelInfo: PooledCellRenderInfo<Row> = {
            data: grandTotal as unknown as Row,
            column: { id: "sector", field: "sector" },
            columnIndex: 0,
            rowId: grandTotal.id,
            rowIndex: 0,
            colSpan: 1,
        };
        const nestedInfo: PooledCellRenderInfo<Row> = {
            ...topLevelInfo,
            column: { id: "cargoCategory", field: "cargoCategory" },
            columnIndex: 1,
        };

        const grandTotalContent: ReactNode = renderGroupCellContent(topLevelInfo, bridge, grid);
        expect(isValidElement(grandTotalContent)).toBe(true);
        if (isValidElement(grandTotalContent)) {
            expect((grandTotalContent.props as { children: ReactNode }).children).toBe("Total:");
        }
        expect(renderGroupCellContent(nestedInfo, bridge, grid)).toBeNull();
        expect(renderGroupCellPlaceholder(topLevelInfo, grid)).toBe("Total:");
        expect(renderGroupCellPlaceholder(nestedInfo, grid)).toBe("");

        const groupTotalTopLevelInfo: PooledCellRenderInfo<Row> = {
            ...topLevelInfo,
            data: groupTotal as unknown as Row,
            rowId: groupTotal.id,
        };
        const groupTotalNestedInfo: PooledCellRenderInfo<Row> = {
            ...nestedInfo,
            data: groupTotal as unknown as Row,
            rowId: groupTotal.id,
        };

        expect(renderGroupCellContent(groupTotalTopLevelInfo, bridge, grid)).toBeNull();
        const groupTotalContent: ReactNode = renderGroupCellContent(groupTotalNestedInfo, bridge, grid);
        expect(isValidElement(groupTotalContent)).toBe(true);
        if (isValidElement(groupTotalContent)) {
            expect((groupTotalContent.props as { children: ReactNode }).children).toBe("Sub Total (Europe)");
        }
        expect(renderGroupCellPlaceholder(groupTotalTopLevelInfo, grid)).toBe("");
        expect(renderGroupCellPlaceholder(groupTotalNestedInfo, grid)).toBe("Sub Total (Europe)");
    });
});

describe("tree data leaf cells", () => {
    it("preserves the tree column value for leaves while retaining grouping suppression", () => {
        const leaf: {
            type: "leaf";
            id: string;
            data: Row;
            level: number;
            parent: GroupRowNode<Row>;
        } = {
            type: "leaf",
            id: "leaf",
            data: { sector: "Europe", cargoCategory: "Chemicals", licenseStatus: "Licensed" },
            level: 1,
            parent: {
                type: "group",
                id: "parent",
                field: "sector",
                key: "Europe",
                level: 0,
                expanded: true,
                childrenCount: 1,
                aggregations: {},
                children: [],
            },
        };
        const column: ColumnLeafDef<Row> = { id: "sector", field: "sector" };
        const treeGrid: GridApi<Row> = {
            getState: () => ({ groupBy: ["sector"], groupColumnMode: "single" }),
            methods: { getTreeRows: () => [] },
        } as unknown as GridApi<Row>;
        const groupingGrid: GridApi<Row> = {
            getState: () => ({ groupBy: ["sector"], groupColumnMode: "single" }),
            methods: {},
        } as unknown as GridApi<Row>;
        const info: PooledCellRenderInfo<Row> = {
            data: leaf as unknown as Row,
            column,
            columnIndex: 0,
            rowId: leaf.id,
            rowIndex: 1,
            colSpan: 1,
        };
        const bridge: ContentBridge<Row> = { registry: {}, context: () => ({}) as SlotRenderContext<Row> };

        expect(renderGroupCellContent(info, bridge, treeGrid)).toBeUndefined();
        expect(renderGroupCellPlaceholder(info, treeGrid)).toBeUndefined();
        expect(renderGroupCellContent(info, bridge, groupingGrid)).toBeDefined();
        expect(renderGroupCellPlaceholder(info, groupingGrid)).toBe("");
        expect(getTreeDataLeafIndent(leaf, column, treeGrid)).toBe(50);
        expect(getTreeDataLeafIndent({ ...leaf, level: 3 }, column, treeGrid)).toBe(90);
        expect(getTreeDataLeafIndent(leaf, { id: "cargoCategory", field: "cargoCategory" }, treeGrid)).toBeUndefined();
        expect(getTreeDataLeafIndent(leaf, column, groupingGrid)).toBeUndefined();
    });
});
