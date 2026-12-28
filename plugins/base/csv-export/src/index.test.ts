import { Grid } from "@omnigrid/core";
import type { ColumnDef, GridActionContext, GridApi } from "@omnigrid/core";
import { describe, expect, it } from "vitest";

import { CsvExportPlugin, serializeCsv } from "./index.js";
import type { CsvExportData } from "./types.js";

interface Row {
    id: string;
    name: string;
    amount: number;
    note: string;
}

const ROWS: Row[] = [
    { id: "a", name: "Ada", amount: 10, note: "first" },
    { id: "b", name: "Bea", amount: 20, note: "second" },
    { id: "c", name: "Cal", amount: 30, note: "third" },
];

describe("serializeCsv", () => {
    it("quotes delimiters, quotes, and line breaks and protects formula-like text", () => {
        const data: CsvExportData<Row> = {
            columns: [
                { id: "name", field: "name", header: "Name" },
                { id: "note", field: "note", header: "Note" },
            ],
            rows: [
                { id: "1", name: 'Ada, "Ace"', amount: 1, note: "=SUM(1,2)\nnext" },
            ],
        };

        expect(serializeCsv(data, { includeBom: false })).toBe(
            'Name,Note\r\n"Ada, ""Ace""","\'=SUM(1,2)\nnext"',
        );
        expect(serializeCsv(data, { includeBom: false, suppressQuotes: true })).toBe(
            "Name,Note\r\nAda, \"Ace\",'=SUM(1,2)\nnext",
        );
    });

    it("uses value getters and formatters and serializes object values as JSON", () => {
        const data: CsvExportData<{ first: string; last: string; score: number; metadata: { active: boolean } }> = {
            columns: [
                { id: "fullName", header: "Full name", valueGetter: (row) => `${row.first} ${row.last}` },
                { id: "score", field: "score", valueFormatter: (value) => `${String(value)} pts` },
                { id: "metadata", field: "metadata" },
            ],
            rows: [{ first: "Ada", last: "Lovelace", score: 9, metadata: { active: true } }],
        };

        expect(serializeCsv(data, { includeBom: false })).toBe(
            'Full name,score,metadata\r\nAda Lovelace,9 pts,"{""active"":true}"',
        );
    });

    it("protects formula-like headers and values while preserving formatted negative numbers", () => {
        const data: CsvExportData<{ dangerous: string; tab: string; wide: string; amount: number }> = {
            columns: [
                { id: "dangerous", field: "dangerous", header: "=Name" },
                { id: "tab", field: "tab", header: "Tab" },
                { id: "wide", field: "wide", header: "Wide" },
                {
                    id: "amount",
                    field: "amount",
                    header: "Amount",
                    valueFormatter: (value: unknown) => `-${String(value)}`,
                },
            ],
            rows: [{ dangerous: "=1", tab: "\t", wide: "＝1", amount: 5 }],
        };

        expect(serializeCsv(data, { includeBom: false })).toBe("'=Name,Tab,Wide,Amount\r\n'=1,'\t,'＝1,-5");
        expect(serializeCsv(data, { includeBom: false, escapeFormulaInjection: false })).toContain("\r\n=1,\t,＝1,-5");
    });

    it("supports configurable field delimiters and rejects invalid delimiters", () => {
        const data: CsvExportData<Row> = {
            columns: [
                { id: "name", field: "name", header: "Name" },
                { id: "amount", field: "amount", header: "Amount" },
            ],
            rows: [{ id: "a", name: "Ada", amount: 10, note: "first" }],
        };

        expect(serializeCsv(data, { delimiter: ";", includeBom: false })).toBe("Name;Amount\r\nAda;10");
        expect(() => serializeCsv(data, { delimiter: "\n" })).toThrow("CSV delimiter must be one character");
    });
});

describe("CsvExportPlugin", () => {
    it("exports grouped definitions as a flat list of leaf columns", () => {
        const columns: ColumnDef<Row>[] = [
            {
                id: "identity",
                header: "Identity",
                children: [
                    { id: "name", field: "name", header: "Name" },
                    { id: "id", field: "id", header: "ID" },
                ],
            },
            {
                id: "details",
                header: "Details",
                children: [{ id: "amount", field: "amount", header: "Amount" }],
            },
        ];
        const exporter: CsvExportPlugin<Row> = new CsvExportPlugin<Row>({ includeBom: false });
        const grid: Grid<Row> = new Grid<Row>({ columns, data: ROWS.slice(0, 1), plugins: [exporter] });

        expect(exporter.serializeCsv()).toBe("Name,ID,Amount\r\nAda,a,10");
        grid.destroy();
    });

    it("exports all sorted rows before pagination and does not mount buttons by default", () => {
        const columns: ColumnDef<Row>[] = [
            { id: "name", field: "name", header: "Name" },
            { id: "amount", field: "amount", header: "Amount" },
        ];
        const exporter: CsvExportPlugin<Row> = new CsvExportPlugin<Row>({ includeBom: false });
        const grid: Grid<Row> = new Grid<Row>({
            columns,
            data: ROWS,
            getRowId: (row: Row) => row.id,
            plugins: [exporter],
        });
        grid.pipeline.registerProcessor({
            stage: "sort",
            process: (rows: Row[]) => [...rows].reverse(),
        });
        grid.pipeline.registerProcessor({
            stage: "paginate",
            process: (rows: Row[]) => rows.slice(0, 1),
        });

        expect(exporter.serializeCsv("all")).toBe("Name,Amount\r\nCal,30\r\nBea,20\r\nAda,10");
        const toolbarActions = grid.actions.getActions("toolbar");
        const contextMenuActions = grid.actions.getActions("contextMenu");
        const selectedAction = toolbarActions.find((action) => action.id === "omnigrid-export-csv-selected");
        const context: GridActionContext<Row> = { api: grid, surface: "toolbar" };

        expect(toolbarActions.map((action) => action.id)).toEqual([
            "omnigrid-export-csv-all",
            "omnigrid-export-csv-selected",
        ]);
        expect(contextMenuActions.map((action) => action.id)).toEqual(toolbarActions.map((action) => action.id));
        expect(selectedAction?.isEnabled?.(context)).toBe(false);
        expect(grid.slots.hasMounts("top")).toBe(false);
        expect(grid.slots.hasMounts("bottom")).toBe(false);

        grid.destroy();
    });

    it("exports selected rows across filters and pagination and exposes methods only while registered", () => {
        const exporter: CsvExportPlugin<Row> = new CsvExportPlugin<Row>({ includeBom: false });
        const grid: Grid<Row> = new Grid<Row>({
            columns: [{ id: "name", field: "name", header: "Name" }],
            data: ROWS,
            getRowId: (row: Row) => row.id,
            plugins: [exporter],
        });
        grid.registerRowSelection({ getSelectedRowIds: () => ["b"] });
        grid.setQuickFilter("cal");

        expect((grid as GridApi<Row>).serializeCsv?.("all")).toBe("Name\r\nCal");
        expect((grid as GridApi<Row>).serializeCsv?.("selected")).toBe("Name\r\nBea");
        expect((grid as GridApi<Row>).downloadCsv).toBeTypeOf("function");
        expect(grid).not.toHaveProperty("registerExportFormat");
        expect(grid).not.toHaveProperty("downloadExport");
        expect(
            grid.actions
                .getActions("toolbar")
                .find((action) => action.id === "omnigrid-export-csv-selected")
                ?.isEnabled?.({ api: grid, surface: "toolbar" }),
        ).toBe(true);

        grid.destroy();
        expect((grid as GridApi<Row>).serializeCsv).toBeUndefined();
        expect((grid as GridApi<Row>).downloadCsv).toBeUndefined();
    });

    it("exports the filtered rows before pagination for the all scope", () => {
        const exporter: CsvExportPlugin<Row> = new CsvExportPlugin<Row>({ includeBom: false });
        const grid: Grid<Row> = new Grid<Row>({
            columns: [{ id: "name", field: "name", header: "Name" }],
            data: ROWS,
            plugins: [exporter],
        });

        grid.setColumnFilter("name", { operator: "startsWith", value: "B" });

        expect(exporter.serializeCsv("all")).toBe("Name\r\nBea");
        grid.destroy();
    });

    it("mounts only configured scope buttons in their requested slots", () => {
        const exporter: CsvExportPlugin<Row> = new CsvExportPlugin<Row>({
            includeBom: false,
            buttons: {
                all: { slot: "top", position: "end" },
                selected: { slot: "bottom", position: "start" },
            },
        });
        const grid: Grid<Row> = new Grid<Row>({
            columns: [{ id: "name", field: "name", header: "Name" }],
            data: ROWS,
            getRowId: (row: Row) => row.id,
            plugins: [exporter],
        });
        const topButton = grid.slots.getMounts("top")[0];
        const bottomButton = grid.slots.getMounts("bottom")[0];

        expect(topButton.position).toBe("end");
        expect(bottomButton.position).toBe("start");
        expect(typeof topButton.content).toBe("function");
        if (typeof topButton.content !== "function") throw new Error("Export button slot provider was not registered");
        const context = { api: grid, state: grid.getState() };
        expect(topButton.content({ ...context, slot: "top" })).toMatchObject({
            type: "button",
            icon: "export",
            tooltip: "Export all rows to CSV",
            ariaLabel: "Export all rows to CSV",
            className: "omnigrid-export-button",
            width: "auto",
        });
        expect(typeof bottomButton.content).toBe("function");
        if (typeof bottomButton.content !== "function") throw new Error("Selected export button slot provider was not registered");
        expect(bottomButton.content({ ...context, slot: "bottom" })).toMatchObject({
            type: "button",
            disabled: true,
            ariaLabel: "Export selected rows to CSV",
        });
        grid.registerRowSelection({ getSelectedRowIds: () => ["a"] });
        expect(bottomButton.content({ ...context, slot: "bottom" })).toMatchObject({
            type: "button",
            disabled: false,
        });

        grid.destroy();
        expect(grid.slots.hasMounts("top")).toBe(false);
        expect(grid.slots.hasMounts("bottom")).toBe(false);
    });

    it("allows custom slot button renderers and updates the CSV delimiter", () => {
        const exporter: CsvExportPlugin<Row> = new CsvExportPlugin<Row>({
            includeBom: false,
            buttons: {
                all: {
                    slot: "top",
                    renderButton: ({ onExport }: { onExport: () => void }) => ({
                        id: "custom-export-button",
                        type: "button",
                        text: "Download CSV",
                        onClick: onExport,
                    }),
                },
            },
        });
        const grid: Grid<Row> = new Grid<Row>({
            columns: [{ id: "name", field: "name", header: "Name" }],
            data: ROWS,
            plugins: [exporter],
        });
        const mount = grid.slots.getMounts("top")[0];

        if (typeof mount.content !== "function") throw new Error("Custom export button slot provider was not registered");
        expect(mount.content({ api: grid, state: grid.getState(), slot: "top" })).toMatchObject({
            id: "custom-export-button",
            type: "button",
            text: "Download CSV",
        });

        exporter.setDelimiter(";");
        expect(exporter.serializeCsv("all")).toBe("Name\r\nAda\r\nBea\r\nCal");

        grid.destroy();
    });
});
