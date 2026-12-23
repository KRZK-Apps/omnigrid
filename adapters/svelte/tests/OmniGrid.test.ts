import {
    Grid,
    type ColumnDef,
    type CheckboxControl,
    type GridApi,
    type GridPlugin,
    type GridState,
    type HeaderRenderParams,
    type RowId,
    type RowRenderParams,
} from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import OmniGrid from "../src/OmniGrid.svelte";
import HeaderClassRulesHarness from "./HeaderClassRulesHarness.svelte";

interface Row {
    id: number;
    name: string;
}

describe("OmniGrid", () => {
    it("suppresses row hover highlighting when configured", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                data: [{ id: 1, name: "Ada" }],
                suppressRowHoverHighlight: true,
            },
        });

        try {
            flushSync();
            const root: HTMLElement | null = target.querySelector(".omnigrid-root");
            expect(root?.classList.contains("omnigrid-no-row-hover")).toBe(true);
        } finally {
            await unmount(component);
        }
    });

    it("leaves the header blank when it is omitted", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                columns: [{ id: "actions", width: 40 }],
                data: [{ id: 1, name: "Ada" }],
            },
        });

        try {
            flushSync();
            expect(target.querySelector('[role="columnheader"]')?.textContent).toBe("");
        } finally {
            await unmount(component);
        }
    });

    it("does not show a tooltip for whitespace-only cell content", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                columns: [
                    {
                        id: "name",
                        field: "name",
                        header: "Name",
                        width: 80,
                        cellRenderer: (): string => "  ",
                    },
                ],
                data: [{ id: 1, name: "Ada" }],
            },
        });

        try {
            flushSync();
            const cellContent: HTMLElement | null = target.querySelector(".omnigrid-cell-content");
            if (!cellContent) throw new Error("Cell content was not rendered");
            Object.defineProperty(cellContent, "scrollWidth", { configurable: true, value: 120 });
            Object.defineProperty(cellContent, "clientWidth", { configurable: true, value: 80 });

            cellContent.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, clientX: 10, clientY: 10 }));
            flushSync();

            const tooltip: HTMLElement | null = document.body.querySelector(".omnigrid-cell-tooltip");
            expect(tooltip?.style.display).toBe("none");
        } finally {
            await unmount(component);
        }
    });

    it("renders a bounded row pool and updates it on a large native scroll jump", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const rows: Row[] = Array.from({ length: 100_000 }, (_value: undefined, index: number) => ({
            id: index,
            name: `Row ${index}`,
        }));
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                if (this.matches(".omnigrid-horizontal-viewport")) return 640;
                if (this.matches(".omnigrid-vertical-scrollport")) return 16;
                return 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                if (this.matches(".omnigrid-horizontal-viewport")) return 360;
                if (this.matches(".omnigrid-vertical-scrollport")) return 328;
                return 0;
            },
        });

        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                    data: rows,
                    getRowId: (row: Row) => row.id,
                },
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            expect(target.querySelector('[role="columnheader"]')?.textContent).toBe("Name");
                const headerMain: HTMLElement | null = target.querySelector('[role="columnheader"] .omnigrid-header-main');
                const headerLabel: HTMLElement | null = target.querySelector('[role="columnheader"] .omnigrid-header-label');
                expect(headerMain?.style.whiteSpace).toBe("nowrap");
                expect(headerLabel?.style.whiteSpace).toBe("nowrap");
            const initialPoolSize: number = target.querySelectorAll("[data-pool-layer] .omnigrid-row").length;
            expect(initialPoolSize).toBeGreaterThan(0);
            expect(initialPoolSize).toBeLessThan(100);
            const initialCellsByRow: Map<HTMLElement, Element | null> = new Map(
                Array.from(target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row")).map((row): [HTMLElement, Element | null] => [
                    row,
                    row.querySelector('[role="cell"]'),
                ]),
            );

            const verticalViewport: HTMLElement | null = target.querySelector('[data-vertical-scroll-viewport="true"]');
            if (!verticalViewport) throw new Error("Vertical scroll viewport was not rendered");
            verticalViewport.scrollTop = 320_000;
            verticalViewport.dispatchEvent(new Event("scroll"));

            const pooledIndexes: number[] = Array.from(target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row")).map((row) =>
                Number(row.dataset.rowIndex),
            );
            expect(Math.max(...pooledIndexes)).toBeGreaterThan(9_000);
            expect(target.querySelectorAll("[data-pool-layer] .omnigrid-row").length).toBeLessThan(100);
            const activeRows: HTMLElement[] = Array.from(target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row")).filter(
                (row) => row.dataset.rowIndex !== undefined,
            );
            expect(activeRows.length).toBeGreaterThan(0);
            const visibleRange = grid.getViewportData().visibleRowRange;
            const visibleRows: HTMLElement[] = activeRows.filter((row) => {
                const rowIndex: number = Number(row.dataset.rowIndex);
                return rowIndex >= visibleRange.start && rowIndex < visibleRange.end;
            });
            expect(visibleRows.length).toBeGreaterThan(0);
            expect(visibleRows.every((row) => row.textContent?.includes(`Row ${row.dataset.rowIndex}`))).toBe(true);
            expect(Array.from(initialCellsByRow).some(([row, cell]) => cell !== null && row.querySelector('[role="cell"]') === cell)).toBe(true);
            expect(grid).toBeInstanceOf(Grid);
            expect(grid.getScrollPosition().scrollTop).toBe(320_000);
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }

        expect(exposed.grid?.isDestroyed()).toBe(true);
    });

    it("renders headless checkbox controls in cell and header renderers", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 640 : 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 360 : 0;
            },
        });

        let changeCount: number = 0;
        const createCheckbox: () => CheckboxControl = (): CheckboxControl => ({
            type: "@omnigrid/checkbox",
            checked: true,
            indeterminate: true,
            disabled: false,
            ariaLabel: "Select row",
            onChange: (): void => {
                changeCount += 1;
            },
        });

        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        {
                            id: "selection",
                            header: "Select",
                            width: 40,
                            align: "center",
                            cellStyle: { padding: 0 },
                            headerStyle: { padding: 0 },
                            headerRenderer: (): CheckboxControl => createCheckbox(),
                            cellRenderer: (): CheckboxControl => createCheckbox(),
                        },
                    ],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                },
            },
        });

        try {
            flushSync();
            const inputs: HTMLInputElement[] = Array.from(
                target.querySelectorAll<HTMLInputElement>('[role="columnheader"] input[type="checkbox"], [role="cell"] input[type="checkbox"]'),
            );
            expect(inputs).toHaveLength(2);
            expect(inputs.every((input) => input.checked && input.indeterminate)).toBe(true);
            expect(target.querySelector<HTMLElement>('[role="columnheader"]')?.style.padding).toBe("0px");
            expect(inputs[1]?.closest<HTMLElement>('[role="cell"]')?.style.padding).toBe("0px");
            expect(inputs[1]?.closest<HTMLElement>('[role="cell"]')?.style.justifyContent).toBe("center");
            inputs[0]?.click();
            expect(changeCount).toBe(1);
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }
    });

    it("refreshes header checkbox state when selection changes", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const selectedRow: Row = { id: 1, name: "Ada" };
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 640 : 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 360 : 0;
            },
        });

        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        {
                            id: "selection",
                            headerRenderer: (): CheckboxControl => ({
                                type: "@omnigrid/checkbox",
                                checked:
                                    (exposed.grid?.getState() as (GridState<Row> & { selection?: { selectedRowIds: RowId[] } }) | undefined)
                                        ?.selection?.selectedRowIds.includes(selectedRow.id) ?? false,
                                indeterminate: false,
                                disabled: false,
                                ariaLabel: "Select all rows",
                                onChange: (): void => {},
                            }),
                            width: 40,
                        },
                        { id: "name", field: "name", header: "Name", width: 220 },
                    ],
                    data: [selectedRow],
                    getRowId: (row: Row) => row.id,
                },
                onGridReady: (grid: Grid<Row>) => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            const headerCheckbox: HTMLInputElement | null = target.querySelector('[role="columnheader"] input[type="checkbox"]');
            expect(headerCheckbox?.checked).toBe(false);

            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            grid.setState(
                (previous) =>
                    ({
                        ...previous,
                        selection: { selectedRowIds: [selectedRow.id], selectedRows: [selectedRow] },
                    }) as GridState<Row>,
                { structural: false },
            );
            grid.refreshCells(["selection"]);
            flushSync();

            expect(target.querySelector<HTMLInputElement>('[role="columnheader"] input[type="checkbox"]')?.checked).toBe(true);
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }
    });

    it("applies leaf header classes, resolvers, and rules", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 640 : 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 360 : 0;
            },
        });

        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        { id: "id", field: "id", header: "ID", width: 100, headerClass: "static-header" },
                        {
                            id: "name",
                            field: "name",
                            header: "Name",
                            width: 220,
                            align: "right",
                            headerClass: ({ column }: HeaderRenderParams<Row>) => `column-${column.id}`,
                            headerClassRules: {
                                "rule-header": ({ column }: HeaderRenderParams<Row>) => column.id === "name",
                            },
                        },
                    ],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                    defaultColumnDef: {
                        getHeaderClass: ({ column }: HeaderRenderParams<Row>) => (column.align === "right" ? "default-numeric-header" : undefined),
                    },
                },
            },
        });

        try {
            flushSync();
            const idHeader: HTMLElement | null = target.querySelector('[role="columnheader"][data-column-id="id"]');
            const nameHeader: HTMLElement | null = target.querySelector('[role="columnheader"][data-column-id="name"]');
            expect(idHeader?.classList.contains("static-header")).toBe(true);
            expect(nameHeader?.classList.contains("column-name")).toBe(true);
            expect(nameHeader?.classList.contains("default-numeric-header")).toBe(true);
            expect(nameHeader?.classList.contains("rule-header")).toBe(true);
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }
    });

    it("re-renders header class rules when column definitions change", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 640 : 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 360 : 0;
            },
        });

        const component = mount(HeaderClassRulesHarness, {
            target,
        });

        try {
            flushSync();
            const headerSelector: string = '[role="columnheader"][data-column-id="amount"]';
            expect(target.querySelector(headerSelector)?.classList.contains("numeric-highlight")).toBe(false);

            target.querySelector("button")?.click();
            flushSync();
            expect(target.querySelector(headerSelector)?.classList.contains("numeric-highlight")).toBe(true);

            target.querySelector("button")?.click();
            flushSync();
            expect(target.querySelector(headerSelector)?.classList.contains("numeric-highlight")).toBe(false);
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }
    });

    it("flashes updated cells when cellFlash is enabled", async () => {
        interface FlashRow {
            id: number;
            salary: number;
            complaints: number;
        }

        const target: HTMLDivElement = document.createElement("div");
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 640 : 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 360 : 0;
            },
        });

        const exposed: { grid: GridApi<FlashRow> | null } = { grid: null };
        const component = mount(OmniGrid<FlashRow>, {
            target,
            props: {
                options: {
                    columns: [
                        { id: "id", field: "id", header: "ID", width: 100 },
                        { id: "salary", field: "salary", header: "Salary", width: 220 },
                        { id: "complaints", field: "complaints", header: "Complaints", width: 220 },
                    ],
                    data: [{ id: 1, salary: 1000, complaints: 0 }],
                    getRowId: (row: FlashRow) => row.id,
                    cellFlash: true,
                },
                onGridReady: (grid: GridApi<FlashRow>) => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            const grid: GridApi<FlashRow> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            grid.applyTransaction({ update: [{ id: 1, salary: 1100, complaints: 0 }] });
            flushSync();

            const salaryCell: HTMLElement | null = target.querySelector('[role="cell"][data-column-id="salary"]');
            const unchangedCell: HTMLElement | null = target.querySelector('[role="cell"][data-column-id="complaints"]');
            if (!salaryCell) throw new Error("Salary cell was not rendered");
            let salaryFlashReflows: number = 0;
            Object.defineProperty(salaryCell, "offsetHeight", {
                configurable: true,
                get(): number {
                    salaryFlashReflows += 1;
                    return 0;
                },
            });
            expect(salaryCell.classList.contains("omnigrid-cell-flashed")).toBe(true);
            expect(unchangedCell?.classList.contains("omnigrid-cell-flashed")).toBe(false);

            grid.applyTransaction({ update: [{ id: 1, salary: 1100, complaints: 1 }] });
            flushSync();

            const complaintsCell: HTMLElement | null = target.querySelector('[role="cell"][data-column-id="complaints"]');
            expect(salaryCell.classList.contains("omnigrid-cell-flashed")).toBe(true);
            expect(complaintsCell?.classList.contains("omnigrid-cell-flashed")).toBe(true);
            expect(salaryFlashReflows).toBe(0);
            expect(target.querySelector<HTMLElement>(".omnigrid-root")?.style.getPropertyValue("--omnigrid-flash-duration")).toBe("1000ms");
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }
    });

    it("applies plugin row classes when a row is clicked and aligns flush content", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 640 : 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                return this.matches(".omnigrid-horizontal-viewport") ? 360 : 0;
            },
        });

        let selectedRowId: RowId | null = null;
        const selectionPlugin: GridPlugin<Row> = {
            name: "test-selection",
            register(api: GridApi<Row>): () => void {
                return api.on("rowClick", (event) => {
                    selectedRowId = event.id;
                    api.setState((previous) => ({ ...previous, groupColumnHeader: String(event.id) }), { structural: false });
                    api.refreshCells(["selection"]);
                });
            },
            getRowClass(params: RowRenderParams<Row>): string | undefined {
                return params.id === selectedRowId ? "plugin-row-selected" : undefined;
            },
        };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        {
                            id: "selection",
                            header: "",
                            width: 40,
                            align: "center",
                            cellStyle: { padding: 0 },
                            cellRenderer: (): CheckboxControl => ({
                                type: "@omnigrid/checkbox",
                                checked: selectedRowId === 1,
                                indeterminate: false,
                                disabled: false,
                                ariaLabel: "Select row",
                                onChange: (): void => {},
                            }),
                        },
                        { id: "name", field: "name", header: "Name", width: 220 },
                        { id: "action", header: "Action", width: 40, align: "center", cellLayout: "flush", cellRenderer: () => "Actions" },
                    ],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                    rowClass: "static-row",
                    getRowClass: () => "dynamic-row",
                    rowClassRules: { "rule-row": () => true },
                    plugins: [selectionPlugin],
                },
            },
        });

        try {
            flushSync();
            const row: HTMLElement | null = target.querySelector<HTMLElement>(".omnigrid-row");
            if (!row) throw new Error("Grid row was not rendered");
            row.click();
            flushSync();
            const updatedRow: HTMLElement | null = target.querySelector<HTMLElement>(".omnigrid-row");
            expect(selectedRowId).toBe(1);
            expect(updatedRow?.classList.contains("static-row")).toBe(true);
            expect(updatedRow?.classList.contains("dynamic-row")).toBe(true);
            expect(updatedRow?.classList.contains("rule-row")).toBe(true);
            expect(updatedRow?.classList.contains("plugin-row-selected")).toBe(true);
            expect(target.querySelector<HTMLInputElement>('[data-column-id="selection"] input[type="checkbox"]')?.checked).toBe(true);
            const actionCell: HTMLElement | undefined = Array.from(target.querySelectorAll<HTMLElement>('[role="cell"]')).find(
                (cell) => cell.textContent === "Actions",
            );
            expect(actionCell?.querySelector<HTMLElement>(".omnigrid-cell-content")?.style.justifyContent).toBe("center");
            expect(actionCell?.querySelector<HTMLElement>(".omnigrid-cell-content")?.style.alignItems).toBe("center");
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }
    });

    it("renders a styled select button and updates its value from the listbox", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        let selectedValue: string = "contains";
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                    data: [{ id: 1, name: "Ada" }],
                },
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            grid.openPopup({
                id: "filter",
                controls: [
                    {
                        id: "operator-field",
                        type: "select",
                        value: selectedValue,
                        options: [
                            { label: "Contains", value: "contains" },
                            { label: "Equals", value: "equals" },
                        ],
                        onChange: (value: string): void => {
                            selectedValue = value;
                        },
                    },
                ],
            });
            flushSync();
            const button: HTMLButtonElement | null = document.body.querySelector<HTMLButtonElement>(".omnigrid-select-button");
            expect(button?.textContent).toContain("Contains");
            expect(button?.getAttribute("aria-haspopup")).toBe("listbox");
            button?.click();
            const popupLayer: HTMLElement | null = button?.closest(".omnigrid-popup")?.parentElement ?? null;
            const listbox: HTMLElement | null = document.body.querySelector<HTMLElement>('[role="listbox"]');
            expect(popupLayer).not.toBeNull();
            expect(listbox?.style.zIndex).toBe(popupLayer ? getComputedStyle(popupLayer).zIndex : "");
            const options: HTMLElement[] = Array.from(document.body.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]'));
            expect(options.map((option) => option.textContent)).toEqual(["Contains", "Equals"]);
            options[1]?.click();
            expect(selectedValue).toBe("equals");
            expect(document.body.querySelector('[role="listbox"]')).toBeNull();
        } finally {
            await unmount(component);
        }
    });

    it("keeps core metrics and selection width in sync with a CSS scale", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const selectionColumnWidths: number[] = [];
        const selectionPlugin: GridPlugin<Row> & {
            updateOptions: (options: { selectionColumnWidth: number }) => void;
        } = {
            name: "@omnigrid/selection-plugin",
            register: (): void => {},
            updateOptions: (pluginOptions: { selectionColumnWidth: number }): void => {
                selectionColumnWidths.push(pluginOptions.selectionColumnWidth);
            },
        };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                    data: [{ id: 1, name: "Ada" }],
                    rowHeight: 40,
                    headerRowHeight: 24,
                    plugins: [selectionPlugin],
                },
                style: "--omnigrid-scale: 1.5;",
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            const root: HTMLElement | null = target.querySelector(".omnigrid-root");
            if (!root) throw new Error("Grid root was not rendered");

            expect(grid.getState().scale).toBe(1.5);
            expect(grid.getState().rowHeight).toBe(60);
            expect(grid.getState().headerRowHeight).toBe(36);
            expect(root.style.getPropertyValue("--omnigrid-scale")).toBe("1.5");
            expect(selectionColumnWidths).toEqual([60]);

            root.style.setProperty("--omnigrid-scale", "2");
            await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
            flushSync();

            expect(grid.getState().scale).toBe(2);
            expect(grid.getState().rowHeight).toBe(80);
            expect(grid.getState().headerRowHeight).toBe(48);
            expect(selectionColumnWidths).toEqual([60, 80]);
        } finally {
            await unmount(component);
        }
    });

    it("reports the full grid height to core, including the header", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                if (this.matches(".omnigrid-horizontal-viewport")) return 640;
                if (this.matches(".omnigrid-vertical-scrollport")) return 16;
                return 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                if (this.matches(".omnigrid-horizontal-viewport")) return 360;
                if (this.matches(".omnigrid-vertical-scrollport")) return 320;
                return 0;
            },
        });

        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                },
                height: 360,
                onGridReady: (grid: Grid<Row>) => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            expect(exposed.grid?.getState().viewport.height).toBe(360);
        } finally {
            await unmount(component);
            if (originalClientWidth) {
                Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            } else {
                delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            }
            if (originalClientHeight) {
                Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            } else {
                delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            }
        }
    });

    it("reflects an explicit grid scale in the root CSS variable", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                    data: [{ id: 1, name: "Ada" }],
                    rowHeight: 40,
                    headerRowHeight: 24,
                    scale: 1.5,
                },
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            const root: HTMLElement | null = target.querySelector(".omnigrid-root");

            expect(grid.getState().scale).toBe(1.5);
            expect(grid.getState().rowHeight).toBe(60);
            expect(grid.getState().headerRowHeight).toBe(36);
            expect(root?.style.getPropertyValue("--omnigrid-scale")).toBe("1.5");
        } finally {
            await unmount(component);
        }
    });

    it("routes wheel and vertical touch gestures from the grid viewport to the vertical scrollport", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                    data: [{ id: 1, name: "Ada" }],
                },
            },
        });

        try {
            flushSync();
            const horizontalViewport: HTMLElement | null = target.querySelector('[data-horizontal-scroll-viewport="true"]');
            const verticalViewport: HTMLElement | null = target.querySelector('[data-vertical-scroll-viewport="true"]');
            if (!horizontalViewport || !verticalViewport) throw new Error("Grid scrollports were not rendered");
            Object.defineProperty(verticalViewport, "clientHeight", { configurable: true, value: 200 });
            Object.defineProperty(verticalViewport, "scrollHeight", { configurable: true, value: 1_000 });

            const pixelWheel: WheelEvent = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 120 });
            horizontalViewport.dispatchEvent(pixelWheel);
            expect(verticalViewport.scrollTop).toBe(120);
            expect(pixelWheel.defaultPrevented).toBe(true);

            const lineWheel: WheelEvent = new WheelEvent("wheel", {
                bubbles: true,
                cancelable: true,
                deltaMode: WheelEvent.DOM_DELTA_LINE,
                deltaY: 2,
            });
            horizontalViewport.dispatchEvent(lineWheel);
            expect(verticalViewport.scrollTop).toBe(184);

            const horizontalScrollBefore: number = horizontalViewport.scrollLeft;
            const mixedWheel: WheelEvent = new WheelEvent("wheel", {
                bubbles: true,
                cancelable: true,
                deltaX: 24,
                deltaY: 16,
            });
            horizontalViewport.dispatchEvent(mixedWheel);
            expect(verticalViewport.scrollTop).toBe(200);
            expect(horizontalViewport.scrollLeft).toBe(horizontalScrollBefore + 24);

            const horizontalWheel: WheelEvent = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 60 });
            horizontalViewport.dispatchEvent(horizontalWheel);
            expect(horizontalWheel.defaultPrevented).toBe(false);
            expect(verticalViewport.scrollTop).toBe(200);

            const startTouch: Event = new Event("touchstart", { bubbles: true });
            Object.defineProperty(startTouch, "touches", { value: [{ clientX: 100, clientY: 300 }] });
            horizontalViewport.dispatchEvent(startTouch);
            const moveTouch: Event = new Event("touchmove", { bubbles: true, cancelable: true });
            Object.defineProperty(moveTouch, "touches", { value: [{ clientX: 102, clientY: 250 }] });
            horizontalViewport.dispatchEvent(moveTouch);

            expect(verticalViewport.scrollTop).toBe(250);
            expect(moveTouch.defaultPrevented).toBe(true);
        } finally {
            await unmount(component);
        }
    });
});
