import {
    type CheckboxControl,
    type ColumnDef,
    Grid,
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
    it("uses grid semantics and roving arrow-key focus", async () => {
        const target: HTMLDivElement = document.createElement("div");
        document.body.appendChild(target);
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        { id: "name", field: "name" },
                        { id: "id", field: "id" },
                    ],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                },
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                },
            },
        });

        try {
            flushSync();
            const gridElement: HTMLElement | null = target.querySelector('[role="grid"]');
            const cells: HTMLElement[] = Array.from(target.querySelectorAll<HTMLElement>('[role="gridcell"]'));
            expect(gridElement?.getAttribute("aria-colcount")).toBe("2");
            expect(cells.map((cell) => cell.tabIndex).filter((tabIndex) => tabIndex === 0)).toHaveLength(0);
            expect(cells[0]?.getAttribute("aria-rowindex")).toBe("2");
            const firstCell: HTMLElement | null = target.querySelector('[role="gridcell"][data-column-id="name"]');
            const secondCell: HTMLElement | null = target.querySelector('[role="gridcell"][data-column-id="id"]');
            if (!firstCell || !secondCell) throw new Error("Grid cells were not rendered");

            secondCell.click();
            flushSync();
            expect(exposed.grid?.getState().activeCell).toEqual({ rowIndex: 0, columnId: "id" });
            expect(firstCell.hasAttribute("data-active")).toBe(false);
            expect(secondCell.getAttribute("data-active")).toBe("true");
            expect(firstCell.tabIndex).toBe(-1);
            expect(secondCell.tabIndex).toBe(0);

            secondCell.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
            flushSync();

            expect(exposed.grid?.getState().activeCell).toEqual({ rowIndex: 0, columnId: "name" });
            expect(firstCell.getAttribute("data-active")).toBe("true");
            expect(secondCell.hasAttribute("data-active")).toBe(false);
            expect(document.activeElement?.getAttribute("data-column-id")).toBe("name");
        } finally {
            await unmount(component);
            target.remove();
        }
    });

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

    it("edits a custom-rendered cell and emits the draft on Enter", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const commits: Array<{ oldValue: unknown; newValue: unknown }> = [];
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        {
                            id: "name",
                            field: "name",
                            editable: true,
                            cellRenderer: ({ value }) => `Custom: ${String(value)}`,
                        },
                    ],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                },
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                    instance.on("cellEditCommit", ({ oldValue, newValue }) => commits.push({ oldValue, newValue }));
                },
            },
        });

        try {
            flushSync();
            const cell: HTMLElement | null = target.querySelector('[role="gridcell"]');
            if (!cell) throw new Error("Cell was not rendered");
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid was not initialized");
                })();
            expect(grid.isCellEditable(1, "name", 0)).toBe(true);
            expect(cell.textContent).toBe("Custom: Ada");
            cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
            flushSync();
            expect(grid.getState().editingCell?.columnId).toBe("name");

            const editor: HTMLInputElement | null = target.querySelector(".omnigrid-cell-editor-control");
            if (!editor) throw new Error("Cell editor was not rendered");
            editor.value = "Grace";
            editor.dispatchEvent(new Event("input", { bubbles: true }));
            flushSync();
            expect(target.querySelector(".omnigrid-cell-editor-control")).toBe(editor);

            editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            flushSync();
            expect(commits).toEqual([{ oldValue: "Ada", newValue: "Grace" }]);
            expect(cell.textContent).toBe("Custom: Ada");
        } finally {
            await unmount(component);
        }
    });

    it("starts editing on a touch double-tap without a native dblclick event", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", editable: true }],
                    data: [{ id: 1, name: "Ada" }],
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
                    throw new Error("Grid was not initialized");
                })();
            const tapCell: (cell: HTMLElement) => void = (cell: HTMLElement): void => {
                const pointerDown: Event = new Event("pointerdown", { bubbles: true });
                Object.defineProperties(pointerDown, {
                    pointerType: { value: "touch" },
                    clientX: { value: 20 },
                    clientY: { value: 20 },
                });
                cell.dispatchEvent(pointerDown);
                cell.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            };

            let cell: HTMLElement | null = target.querySelector('[role="gridcell"][data-column-id="name"]');
            if (!cell) throw new Error("Grid cell was not rendered");
            tapCell(cell);
            flushSync();
            expect(grid.getState().editingCell).toBeNull();

            cell = target.querySelector('[role="gridcell"][data-column-id="name"]');
            if (!cell) throw new Error("Grid cell was not rendered after the first tap");
            tapCell(cell);
            flushSync();
            expect(grid.getState().editingCell?.columnId).toBe("name");
        } finally {
            await unmount(component);
        }
    });

    it("uses the shared select control and commits its selected value on Enter", async () => {
        interface ChoiceRow {
            id: number;
            status: string;
        }

        const target: HTMLDivElement = document.createElement("div");
        const commits: unknown[] = [];
        const exposed: { grid: Grid<ChoiceRow> | null } = { grid: null };
        const component = mount(OmniGrid<ChoiceRow>, {
            target,
            props: {
                options: {
                    columns: [
                        {
                            id: "status",
                            field: "status",
                            editable: true,
                            editor: {
                                type: "select",
                                options: [
                                    { value: "draft", label: "Draft" },
                                    { value: "done", label: "Done" },
                                ],
                            },
                        },
                    ],
                    data: [{ id: 1, status: "draft" }],
                    getRowId: (row: ChoiceRow) => row.id,
                },
                onGridReady: (instance: Grid<ChoiceRow>) => {
                    exposed.grid = instance;
                    instance.on("cellEditCommit", ({ newValue }) => commits.push(newValue));
                },
            },
        });

        try {
            flushSync();
            const cell: HTMLElement | null = target.querySelector('[role="gridcell"]');
            if (!cell) throw new Error("Cell was not rendered");
            cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
            flushSync();

            const selectButton: HTMLButtonElement | null = target.querySelector(".omnigrid-select-button");
            if (!selectButton) throw new Error("Select editor was not rendered");
            selectButton.click();
            flushSync();
            const doneOption: HTMLElement | null = document.body.querySelector('[role="option"]:last-child');
            if (!doneOption) throw new Error("Select option was not rendered");
            doneOption.click();
            flushSync();

            const activeSelectButton: HTMLButtonElement | null = target.querySelector(".omnigrid-select-button");
            if (!activeSelectButton) throw new Error("Select editor was not refreshed");
            activeSelectButton.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            flushSync();
            expect(commits).toEqual(["done"]);
            expect(exposed.grid?.getState().editingCell).toBeNull();
        } finally {
            await unmount(component);
        }
    });

    it("opens the next editable cell's editor when tabbing from an editor", async () => {
        const target: HTMLDivElement = document.createElement("div");
        document.body.appendChild(target);
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        { id: "name", field: "name", editable: true },
                        { id: "id", field: "id", editable: true },
                    ],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                },
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                },
            },
        });

        try {
            flushSync();
            const cells: HTMLElement[] = Array.from(target.querySelectorAll<HTMLElement>('[role="gridcell"]'));
            if (cells.length < 2) throw new Error("Editable cells were not rendered");
            if (!exposed.grid?.startEdit(1, "name", 0)) throw new Error("The first cell did not enter edit mode");
            flushSync();
            const firstCell: HTMLElement | undefined = target.querySelector<HTMLElement>('[role="gridcell"][data-column-id="name"]') ?? undefined;
            if (!firstCell) throw new Error("The first cell was not found");
            firstCell.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
            flushSync();

            expect(exposed.grid?.getState().editingCell?.columnId).toBe("id");
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
            expect(document.activeElement?.classList.contains("omnigrid-cell-editor-control")).toBe(true);
        } finally {
            await unmount(component);
            target.remove();
        }
    });

    it("commits an editor when focus leaves the cell", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const commits: unknown[] = [];
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", editable: true }],
                    data: [{ id: 1, name: "Ada" }],
                    getRowId: (row: Row) => row.id,
                },
                onGridReady: (instance: Grid<Row>) => {
                    exposed.grid = instance;
                    instance.on("cellEditCommit", ({ newValue }) => commits.push(newValue));
                },
            },
        });

        try {
            flushSync();
            const cell: HTMLElement | null = target.querySelector('[role="gridcell"]');
            if (!cell) throw new Error("Cell was not rendered");
            cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
            flushSync();
            const editor: HTMLInputElement | null = target.querySelector(".omnigrid-cell-editor-control");
            if (!editor) throw new Error("Cell editor was not rendered");
            editor.value = "Grace";
            editor.dispatchEvent(new Event("input", { bubbles: true }));
            flushSync();
            editor.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }));
            flushSync();

            expect(commits).toEqual(["Grace"]);
            expect(exposed.grid?.getState().editingCell).toBeNull();
        } finally {
            await unmount(component);
        }
    });

    it("opens the date calendar from its icon without committing the cell edit", async () => {
        interface DateRow {
            id: number;
            date: string;
        }

        const target: HTMLDivElement = document.createElement("div");
        const commits: unknown[] = [];
        const exposed: { grid: Grid<DateRow> | null } = { grid: null };
        const component = mount(OmniGrid<DateRow>, {
            target,
            props: {
                options: {
                    columns: [{ id: "date", field: "date", editable: true, editor: "date" }],
                    data: [{ id: 1, date: "2026-01-15" }],
                    getRowId: (row: DateRow) => row.id,
                },
                onGridReady: (instance: Grid<DateRow>) => {
                    exposed.grid = instance;
                    instance.on("cellEditCommit", ({ newValue }) => commits.push(newValue));
                },
            },
        });

        try {
            flushSync();
            const cell: HTMLElement | null = target.querySelector('[role="gridcell"]');
            if (!cell) throw new Error("Cell was not rendered");
            cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
            flushSync();

            const editor: HTMLInputElement | null = target.querySelector(".omnigrid-cell-editor-control");
            const calendarButton: HTMLButtonElement | null = target.querySelector(".omnigrid-date-picker-button");
            if (!editor || !calendarButton) throw new Error("Date editor or calendar button was not rendered");
            const pointerDown: Event = new Event("pointerdown", { bubbles: true, cancelable: true });
            calendarButton.dispatchEvent(pointerDown);
            calendarButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
            flushSync();

            expect(pointerDown.defaultPrevented).toBe(true);
            expect(exposed.grid?.getState().editingCell?.columnId).toBe("date");
            expect(document.querySelector(".omnigrid-date-picker-popup")).not.toBeNull();
            expect(commits).toEqual([]);
        } finally {
            await unmount(component);
            expect(document.querySelector(".omnigrid-date-picker-popup")).toBeNull();
        }
    });

    it("opens the date calendar with Space and keeps Clear as a draft until Enter", async () => {
        interface DateRow {
            id: number;
            date: string;
        }

        const target: HTMLDivElement = document.createElement("div");
        const commits: unknown[] = [];
        const exposed: { grid: Grid<DateRow> | null } = { grid: null };
        const component = mount(OmniGrid<DateRow>, {
            target,
            props: {
                options: {
                    columns: [{ id: "date", field: "date", editable: true, editor: "date" }],
                    data: [{ id: 1, date: "2026-01-15" }],
                    getRowId: (row: DateRow) => row.id,
                },
                onGridReady: (instance: Grid<DateRow>) => {
                    exposed.grid = instance;
                    instance.on("cellEditCommit", ({ newValue }) => commits.push(newValue));
                },
            },
        });

        try {
            flushSync();
            const cell: HTMLElement | null = target.querySelector('[role="gridcell"]');
            if (!cell) throw new Error("Cell was not rendered");
            cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
            flushSync();

            let editor: HTMLInputElement | null = target.querySelector(".omnigrid-cell-editor-control");
            if (!editor) throw new Error("Date editor was not rendered");
            editor.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
            const selectedDay: HTMLButtonElement | null = document.querySelector('[data-date="2026-01-15"]');
            if (!selectedDay) throw new Error("Selected calendar day was not rendered");
            expect(selectedDay.style.border).toBe("1px solid");
            selectedDay.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
            const nextDay: HTMLButtonElement | null = document.querySelector('[data-date="2026-01-16"]');
            if (!nextDay) throw new Error("Keyboard navigation did not render the next day");
            nextDay.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            flushSync();
            expect(exposed.grid?.getState().editingCell?.draftValue).toBe("2026-01-16");

            editor = target.querySelector(".omnigrid-cell-editor-control");
            if (!editor) throw new Error("Date editor was not restored");
            editor.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
            const clearButton: HTMLButtonElement | null = document.querySelector(
                ".omnigrid-date-picker-actions .omnigrid-date-picker-action",
            );
            if (!clearButton) throw new Error("Calendar actions were not rendered");
            expect(clearButton.textContent).toBe("Clear");
            expect(clearButton.nextElementSibling?.textContent).toBe("Today");
            clearButton.click();
            flushSync();

            expect(exposed.grid?.getState().editingCell?.draftValue).toBeNull();
            expect(commits).toEqual([]);
            editor = target.querySelector(".omnigrid-cell-editor-control");
            if (!editor) throw new Error("Date editor was not restored");
            editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            flushSync();
            expect(commits).toEqual([null]);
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

    it("shows a tooltip when cell content overflows", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                columns: [{ id: "name", field: "name", header: "Name", width: 80 }],
                data: [{ id: 1, name: "A long cell value that does not fit" }],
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
            expect(tooltip?.style.display).toBe("block");
            expect(tooltip?.textContent).toBe("A long cell value that does not fit");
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
            const headerLabel: HTMLElement | null = target.querySelector(
                '[role="columnheader"] .omnigrid-header-label',
            );
            expect(headerMain?.style.whiteSpace).toBe("nowrap");
            expect(headerLabel?.style.whiteSpace).toBe("nowrap");
            const initialPoolSize: number = target.querySelectorAll("[data-pool-layer] .omnigrid-row").length;
            expect(initialPoolSize).toBeGreaterThan(0);
            expect(initialPoolSize).toBeLessThan(100);
            const initialCellsByRow: Map<HTMLElement, Element | null> = new Map(
                Array.from(target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row")).map(
                    (row): [HTMLElement, Element | null] => [row, row.querySelector('[role="gridcell"]')],
                ),
            );

            const verticalViewport: HTMLElement | null = target.querySelector('[data-vertical-scroll-viewport="true"]');
            if (!verticalViewport) throw new Error("Vertical scroll viewport was not rendered");
            verticalViewport.scrollTop = 320_000;
            verticalViewport.dispatchEvent(new Event("scroll"));

            const pooledIndexes: number[] = Array.from(
                target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row"),
            ).map((row) => Number(row.dataset.rowIndex));
            expect(Math.max(...pooledIndexes)).toBeGreaterThan(9_000);
            expect(target.querySelectorAll("[data-pool-layer] .omnigrid-row").length).toBeLessThan(100);
            const activeRows: HTMLElement[] = Array.from(
                target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row"),
            ).filter((row) => row.dataset.rowIndex !== undefined);
            expect(activeRows.length).toBeGreaterThan(0);
            const visibleRange = grid.getViewportData().visibleRowRange;
            const visibleRows: HTMLElement[] = activeRows.filter((row) => {
                const rowIndex: number = Number(row.dataset.rowIndex);
                return rowIndex >= visibleRange.start && rowIndex < visibleRange.end;
            });
            expect(visibleRows.length).toBeGreaterThan(0);
            expect(visibleRows.every((row) => row.textContent?.includes(`Row ${row.dataset.rowIndex}`))).toBe(true);
            expect(
                Array.from(initialCellsByRow).some(
                    ([row, cell]) => cell !== null && row.querySelector('[role="gridcell"]') === cell,
                ),
            ).toBe(true);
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
                target.querySelectorAll<HTMLInputElement>(
                    '[role="columnheader"] input[type="checkbox"], [role="gridcell"] input[type="checkbox"]',
                ),
            );
            expect(inputs).toHaveLength(2);
            expect(inputs.every((input) => input.checked && input.indeterminate)).toBe(true);
            expect(target.querySelector<HTMLElement>('[role="columnheader"]')?.style.padding).toBe("0px");
            expect(inputs[1]?.closest<HTMLElement>('[role="gridcell"]')?.style.padding).toBe("0px");
            expect(inputs[1]?.closest<HTMLElement>('[role="gridcell"]')?.style.justifyContent).toBe("center");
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
                                    (
                                        exposed.grid?.getState() as
                                            (GridState<Row> & { selection?: { selectedRowIds: RowId[] } }) | undefined
                                    )?.selection?.selectedRowIds.includes(selectedRow.id) ?? false,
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
            const headerCheckbox: HTMLInputElement | null = target.querySelector(
                '[role="columnheader"] input[type="checkbox"]',
            );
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

            expect(
                target.querySelector<HTMLInputElement>('[role="columnheader"] input[type="checkbox"]')?.checked,
            ).toBe(true);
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
                        getHeaderClass: ({ column }: HeaderRenderParams<Row>) =>
                            column.align === "right" ? "default-numeric-header" : undefined,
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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

            const salaryCell: HTMLElement | null = target.querySelector('[role="gridcell"][data-column-id="salary"]');
            const unchangedCell: HTMLElement | null = target.querySelector(
                '[role="gridcell"][data-column-id="complaints"]',
            );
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

            const complaintsCell: HTMLElement | null = target.querySelector(
                '[role="gridcell"][data-column-id="complaints"]',
            );
            expect(salaryCell.classList.contains("omnigrid-cell-flashed")).toBe(true);
            expect(complaintsCell?.classList.contains("omnigrid-cell-flashed")).toBe(true);
            expect(salaryFlashReflows).toBe(0);
            expect(
                target
                    .querySelector<HTMLElement>(".omnigrid-root")
                    ?.style.getPropertyValue("--omnigrid-flash-duration"),
            ).toBe("1000ms");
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
                    api.setState((previous) => ({ ...previous, groupColumnHeader: String(event.id) }), {
                        structural: false,
                    });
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
                        {
                            id: "action",
                            header: "Action",
                            width: 40,
                            align: "center",
                            cellLayout: "flush",
                            cellRenderer: () => "Actions",
                        },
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
            expect(
                target.querySelector<HTMLInputElement>('[data-column-id="selection"] input[type="checkbox"]')?.checked,
            ).toBe(true);
            const actionCell: HTMLElement | undefined = Array.from(
                target.querySelectorAll<HTMLElement>('[role="gridcell"]'),
            ).find((cell) => cell.textContent === "Actions");
            expect(actionCell?.querySelector<HTMLElement>(".omnigrid-cell-content")?.style.justifyContent).toBe(
                "center",
            );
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
            const button: HTMLButtonElement | null =
                document.body.querySelector<HTMLButtonElement>(".omnigrid-select-button");
            expect(button?.textContent).toContain("Contains");
            expect(button?.getAttribute("aria-haspopup")).toBe("listbox");
            button?.click();
            const popupLayer: HTMLElement | null = button?.closest(".omnigrid-popup")?.parentElement ?? null;
            const listbox: HTMLElement | null = document.body.querySelector<HTMLElement>('[role="listbox"]');
            expect(popupLayer).not.toBeNull();
            expect(listbox?.style.zIndex).toBe(popupLayer ? getComputedStyle(popupLayer).zIndex : "");
            const options: HTMLElement[] = Array.from(
                document.body.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]'),
            );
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
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
            const horizontalViewport: HTMLElement | null = target.querySelector(
                '[data-horizontal-scroll-viewport="true"]',
            );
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

            const horizontalWheel: WheelEvent = new WheelEvent("wheel", {
                bubbles: true,
                cancelable: true,
                deltaX: 60,
            });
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
