import type { ColumnDef, ScrollPosition, SlotContent, SlotMount, SlotName, UIButtonControl, UIControlDescriptor } from "@omnigrid/core";
import { Grid } from "@omnigrid/core";
import { describe, expect, it, vi } from "vitest";
import { SelectionPlugin } from "@omnigrid/selection-plugin";

import { PaginationPlugin } from "./index";

interface Row {
    value: number;
}

function getBlockContent<T>(mount: SlotMount<T>, grid: Grid<T>, slot: SlotName = "bottom"): SlotContent {
    grid.getProcessedData();
    if (typeof mount.content !== "function") {
        return mount.content;
    }
    return mount.content({ api: grid, state: grid.getState(), slot });
}

function asControlDescriptor<T>(content: SlotContent): UIControlDescriptor<T> {
    if (!content || typeof content !== "object" || !("type" in content)) {
        throw new Error("Expected a control descriptor");
    }
    return content as UIControlDescriptor<T>;
}

function findControl<T>(descriptor: UIControlDescriptor<T>, id: string): UIControlDescriptor<T> | undefined {
    if (descriptor.id === id) return descriptor;
    if ("children" in descriptor && Array.isArray(descriptor.children)) {
        for (const child of descriptor.children) {
            const found = findControl(child, id);
            if (found) return found;
        }
    }
    return undefined;
}

describe("PaginationPlugin icons", () => {
    it("renders icon-only controls for first, previous, next, and last pages", () => {
        const columns: ColumnDef<Row>[] = [{ id: "value", field: "value", header: "Value" }];
        const grid = new Grid<Row>({
            columns,
            data: Array.from({ length: 25 }, (_, value) => ({ value })),
            plugins: [new PaginationPlugin<Row>({ pageSize: 10 })],
        });
        const mounts = grid.getSlotMounts("bottom");
        expect(mounts).toHaveLength(1);
        const navigation = asControlDescriptor<Row>(getBlockContent(mounts[0], grid));
        expect(navigation.type).toBe("group");
        expect(navigation.id).toBe("navigation-group");
        expect(navigation.direction).toBe("row");
        expect(navigation.gap).toBe("var(--omnigrid-control-gap, 8px)");
        const buttons = (navigation.children as UIControlDescriptor<Row>[]).filter(
            (child): child is UIButtonControl => child.type === "button",
        );
        expect(buttons).toHaveLength(4);
        expect(buttons.map((control) => control.ariaLabel)).toEqual([
            "First page",
            "Previous page",
            "Next page",
            "Last page",
        ]);
        expect(buttons.map((control) => control.icon)).toEqual([
            "chevron-first",
            "chevron-left",
            "chevron-right",
            "chevron-last",
        ]);
        expect(buttons.map((control) => control.width)).toEqual(["auto", "auto", "auto", "auto"]);
    });

    it("allows each pager control icon to be replaced through plugin options", () => {
        const customIcon: SlotNodeContent<Row> = { type: "node", tag: "svg", attrs: { "data-custom": "true" } };
        const grid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: [{ value: 1 }],
            plugins: [new PaginationPlugin<Row>({ icons: { prev: customIcon } })],
        });
        const mounts = grid.getSlotMounts("bottom");
        const navigation = asControlDescriptor<Row>(getBlockContent(mounts[0], grid));
        const prevButton = findControl(navigation, "page-prev");
        expect(prevButton).toMatchObject({ type: "button", icon: "@omnigrid/pagination:prev" });
        expect(grid.icons.get("@omnigrid/pagination:prev")).toBe(customIcon);
    });
});

describe("PaginationPlugin control blocks and placement", () => {
    it("shows navigation by default and renders individual mounts per block when enabled", () => {
        const defaultGrid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: [{ value: 1 }],
            plugins: [new PaginationPlugin<Row>()],
        });
        const defaultMounts = defaultGrid.getSlotMounts("bottom");
        expect(defaultMounts).toHaveLength(1);
        expect(defaultMounts[0].id).toBe("@omnigrid/pagination:navigation");

        const grid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: Array.from({ length: 25 }, (_, value) => ({ value })),
            plugins: [new PaginationPlugin<Row>({ pageSize: 10, blocks: ["rowInfo", "pageSize", "navigation"] })],
        });
        const mounts = grid.getSlotMounts("bottom");
        expect(mounts).toHaveLength(3);
        expect(mounts.map((m) => m.id)).toEqual([
            "@omnigrid/pagination:rowInfo",
            "@omnigrid/pagination:pageSize",
            "@omnigrid/pagination:navigation",
        ]);

        const rowInfoContent = asControlDescriptor<Row>(getBlockContent(mounts[0], grid));
        expect(rowInfoContent).toMatchObject({ type: "label", id: "rowInfo-info", text: "Rows 1–10 of 25" });

        const pageSizeContent = asControlDescriptor<Row>(getBlockContent(mounts[1], grid));
        expect(pageSizeContent).toMatchObject({ type: "group", id: "page-size-group" });
        const pageSizeSelect = findControl(pageSizeContent, "page-size-select");
        expect(pageSizeSelect).toMatchObject({ type: "select", value: "10" });

        const navigationContent = asControlDescriptor<Row>(getBlockContent(mounts[2], grid));
        expect(navigationContent).toMatchObject({ type: "group", id: "navigation-group" });
    });

    it("allows placing pagination blocks in custom slots, positions, and priorities", () => {
        const grid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: Array.from({ length: 100 }, (_, value) => ({ value })),
            plugins: [
                new PaginationPlugin<Row>({
                    blocks: [
                        { name: "rowInfo", slot: "top", position: "start", priority: 10 },
                        { name: "pageSize", slot: "bottom", position: "start", priority: 5 },
                        { name: "navigation", slot: "bottom", position: "end", priority: 0 },
                    ],
                }),
            ],
        });

        const topMounts = grid.getSlotMounts("top");
        expect(topMounts).toHaveLength(1);
        expect(topMounts[0]).toMatchObject({
            id: "@omnigrid/pagination:rowInfo",
            slot: "top",
            position: "start",
            priority: 10,
        });

        const bottomMounts = grid.getSlotMounts("bottom");
        expect(bottomMounts).toHaveLength(2);
        expect(bottomMounts[0]).toMatchObject({
            id: "@omnigrid/pagination:navigation",
            slot: "bottom",
            position: "end",
            priority: 0,
        });
        expect(bottomMounts[1]).toMatchObject({
            id: "@omnigrid/pagination:pageSize",
            slot: "bottom",
            position: "start",
            priority: 5,
        });
    });

    it("opens the page-size menu above bottom controls and resets to page one on selection", () => {
        const plugin = new PaginationPlugin<Row>({
            pageSize: 10,
            blocks: ["pageSize", "navigation"],
        });
        const grid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: Array.from({ length: 25 }, (_, value) => ({ value })),
            plugins: [plugin],
        });
        grid.getProcessedData();
        plugin.goToPage(2);

        const mounts = grid.getSlotMounts("bottom");
        const pageSizeBlock = asControlDescriptor<Row>(getBlockContent(mounts[0], grid));
        const pageSizeSelect = findControl(pageSizeBlock, "page-size-select") as UIControlDescriptor<Row> & { onChange: (value: string) => void };
        expect(pageSizeSelect).toBeDefined();
        pageSizeSelect.onChange?.("20");

        expect(plugin.getState()).toMatchObject({ page: 1, pageSize: 20, totalPages: 2 });
        expect(() => plugin.setPageSize(0)).toThrow("Automatic pagination requires pageSize: 0 in the plugin options");
    });

    it("renders the page-size select in the top slot", () => {
        const plugin = new PaginationPlugin<Row>({ pageSize: 10, slot: "top", blocks: ["pageSize"] });
        const grid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: Array.from({ length: 25 }, (_, value) => ({ value })),
            plugins: [plugin],
        });
        const mount = grid.getSlotMounts("top")[0];
        const pageSizeBlock = asControlDescriptor<Row>(getBlockContent(mount, grid, "top"));
        const pageSizeSelect = findControl(pageSizeBlock, "page-size-select");
        expect(pageSizeSelect).toMatchObject({ type: "select", value: "10" });
        expect((pageSizeSelect as any).options).toBeDefined();
    });

    it("rejects pagination blocks configured in a side slot", () => {
        // @ts-expect-error Side slots are intentionally unavailable for pagination.
        expect(() => new PaginationPlugin<Row>({ slot: "left" })).toThrow(
            "Pagination blocks can only be placed in the top or bottom slot",
        );
    });

    it("shows the configurable-width quick-jump field and jumps on Enter", () => {
        const plugin = new PaginationPlugin<Row>({ quickJump: true, pageInputCharacters: 3 });
        const grid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: Array.from({ length: 300 }, (_, value) => ({ value })),
            plugins: [plugin],
        });
        grid.getProcessedData();
        const mounts = grid.getSlotMounts("bottom");
        const navigation = asControlDescriptor<Row>(getBlockContent(mounts[0], grid));
        const pageInputGroup = findControl(navigation, "page-input-group");
        expect(pageInputGroup).toBeDefined();
        expect(pageInputGroup?.type).toBe("group");
        const pageInput = findControl(pageInputGroup!, "page-input");
        expect(pageInput).toMatchObject({ type: "number", placeholder: "1", width: "calc(3ch + 52px)" });
        expect((pageInput as any).size).toBeUndefined(); // number input doesn't have size

        pageInput?.onEnter?.();

        expect(plugin.getState().page).toBe(1); // invalid page (empty input)
    });

    it("uses the viewport height for automatic page size and keeps Auto first in the selector", () => {
        const plugin = new PaginationPlugin<Row>({
            pageSize: 0,
            pageSizes: [5, 2],
            blocks: ["pageSize"],
        });
        const grid = new Grid<Row>({
            columns: [
                {
                    id: "outer",
                    header: "Outer",
                    children: [
                        {
                            id: "inner",
                            header: "Inner",
                            children: [{ id: "value", field: "value", header: "Value" }],
                        },
                    ],
                },
            ],
            data: Array.from({ length: 5 }, (_, value) => ({ value })),
            rowHeight: 20,
            plugins: [plugin],
        });

        grid.setViewport({ height: 110 });
        expect(grid.getProcessedData().map((row) => row.value)).toEqual([0, 1]);
        expect(plugin.getState()).toMatchObject({ pageSize: 0, totalRows: 5, totalPages: 3 });

        const pageSizeMount = grid.getSlotMounts("bottom")[0];
        const pageSizeBlock = asControlDescriptor<Row>(getBlockContent(pageSizeMount, grid));
        const pageSizeSelect = findControl(pageSizeBlock, "page-size-select");
        expect(pageSizeSelect).toBeDefined();
        expect((pageSizeSelect as any).options).toBeDefined();
        const options = (pageSizeSelect as any).options;
        expect(options[0]).toMatchObject({ value: "0", label: "Auto" });
        expect(options[1]).toMatchObject({ value: "5", label: "5" });
        expect(options[2]).toMatchObject({ value: "2", label: "2" });

        grid.setColumns([{ id: "value", field: "value", header: "Value" }]);
        expect(grid.getProcessedData().map((row) => row.value)).toEqual([0, 1, 2, 3]);
        expect(plugin.getState()).toMatchObject({ pageSize: 0, totalRows: 5, totalPages: 2 });
    });

    it("does not slice data in server mode and requests page changes with the effective page size", () => {
        const onChange = vi.fn();
        const rows = [{ value: 1 }, { value: 2 }];
        const plugin = new PaginationPlugin<Row>({
            mode: "server",
            pageSize: 10,
            totalRows: 25,
            onChange,
        });
        const grid = new Grid<Row>({
            columns: [{ id: "value", field: "value", header: "Value" }],
            data: rows,
            plugins: [plugin],
        });

        expect(grid.getProcessedData()).toEqual(rows);
        expect(plugin.getState()).toMatchObject({ totalRows: 25, totalPages: 3 });
        plugin.goToPage(2);
        expect(onChange).toHaveBeenLastCalledWith({ page: 2, pageSize: 10 });

        plugin.setPageSize(20);
        expect(onChange).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 });

        plugin.goToPage(2);
        plugin.setTotalRows(15);
        expect(plugin.getState()).toMatchObject({ page: 1, totalRows: 15, totalPages: 1 });
        expect(onChange).toHaveBeenLastCalledWith({ page: 1, pageSize: 20 });
    });
});

describe("PaginationPlugin removal", () => {
    it("shows all rows and unmounts its slots when the plugin is dropped", () => {
        const data: Row[] = Array.from({ length: 25 }, (_, i) => ({ value: i }));
        const columns: ColumnDef<Row>[] = [{ id: "value", field: "value", header: "Value", width: 100 }];
        const plugin = new PaginationPlugin<Row>({ pageSize: 10 });
        const grid = new Grid<Row>({ columns, data, plugins: [plugin] });
        expect(grid.getProcessedData()).toHaveLength(10);
        expect(grid.getSlotMounts("bottom").length).toBeGreaterThan(0);

        grid.setPlugins([]);
        expect(grid.getProcessedData()).toHaveLength(25);
        expect(grid.getSlotMounts("bottom")).toHaveLength(0);
    });
});

describe("PaginationPlugin + SelectionPlugin integration", () => {
    it("resets the native scroll position when navigating to a different page", () => {
        const data: Row[] = Array.from({ length: 25 }, (_, i) => ({ value: i }));
        const columns: ColumnDef<Row>[] = [{ id: "value", field: "value", header: "Value" }];
        const pagination = new PaginationPlugin<Row>({ pageSize: 10 });
        const grid = new Grid<Row>({ columns, data, plugins: [pagination] });
        const scrollPositions: ScrollPosition[] = [];

        grid.scrollTo({ scrollTop: 600 });
        grid.on("scrollTo", (position) => scrollPositions.push(position));

        pagination.goToPage(2);

        expect(scrollPositions).toEqual([{ scrollTop: 0, scrollLeft: 0 }]);
        expect(grid.getScrollPosition()).toEqual({ scrollTop: 0, scrollLeft: 0 });

        grid.destroy();
    });

    it("clears the selection when navigating to a different page", () => {
        const data: Row[] = Array.from({ length: 25 }, (_, i) => ({ value: i }));
        const columns: ColumnDef<Row>[] = [{ id: "value", field: "value", header: "Value" }];
        const pagination = new PaginationPlugin<Row>({ pageSize: 10 });
        const selection = new SelectionPlugin<Row>({ mode: "multiple" });
        const grid = new Grid<Row>({ columns, data, plugins: [pagination, selection] });

        selection.toggleRow(grid.getRowId(data[5], 5), 5);
        expect(selection.getSelectedRowIds()).toHaveLength(1);

        pagination.goToPage(2);
        expect(selection.getSelectedRowIds()).toHaveLength(0);

        grid.destroy();
    });

    it("clears the selection when the page size changes", () => {
        const data: Row[] = Array.from({ length: 25 }, (_, i) => ({ value: i }));
        const columns: ColumnDef<Row>[] = [{ id: "value", field: "value", header: "Value" }];
        const pagination = new PaginationPlugin<Row>({ pageSize: 10 });
        const selection = new SelectionPlugin<Row>({ mode: "multiple" });
        const grid = new Grid<Row>({ columns, data, plugins: [pagination, selection] });

        selection.toggleRow(grid.getRowId(data[5], 5), 5);
        expect(selection.getSelectedRowIds()).toHaveLength(1);

        pagination.setPageSize(20);
        expect(selection.getSelectedRowIds()).toHaveLength(0);

        grid.destroy();
    });
});