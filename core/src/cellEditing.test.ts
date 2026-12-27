import { createCellEditorDescriptor } from "./cellEditing";
import { Grid } from "./grid";
import type { ColumnDef, ColumnLeafDef } from "./types";

interface Row {
    id: number;
    name: string;
    amount: number;
    locked: boolean;
}

const data: Row[] = [{ id: 1, name: "Ada", amount: 10, locked: false }];

describe("Grid cell editing", () => {
    it("refreshes both previously active and newly active cell columns", () => {
        const grid = new Grid<Row>({
            data,
            columns: [
                { id: "name", field: "name", editable: true },
                { id: "amount", field: "amount", editable: true },
            ],
            getRowId: (row) => row.id,
        });
        const refreshes: Array<readonly string[] | undefined> = [];
        grid.on("cellsRefresh", ({ columnIds }) => refreshes.push(columnIds));

        grid.setActiveCell({ rowIndex: 0, columnId: "name" });
        grid.setActiveCell({ rowIndex: 0, columnId: "amount" });
        expect(refreshes).toEqual([["name"], ["name", "amount"]]);

        expect(grid.startEdit(1, "name", 0)).toBe(true);
        expect(refreshes[2]).toEqual(["amount", "name"]);
    });

    it("resolves column editability before the grid rule and rejects valueGetter-only columns", () => {
        const columns: ColumnDef<Row>[] = [
            { id: "name", field: "name", editable: false },
            { id: "amount", field: "amount", editable: ({ row }) => !row.locked },
            { id: "computed", valueGetter: (row) => row.amount * 2 },
            { id: "computed-field", field: "amount", valueGetter: (row) => row.amount * 2 },
        ];
        const grid = new Grid<Row>({ data, columns, getRowId: (row) => row.id, editable: true });

        expect(grid.isCellEditable(1, "name")).toBe(false);
        expect(grid.isCellEditable(1, "amount")).toBe(true);
        expect(grid.isCellEditable(1, "computed")).toBe(false);
        expect(grid.isCellEditable(1, "computed-field")).toBe(false);
    });

    it("commits a parsed value as an event without mutating the data", () => {
        const columns: ColumnDef<Row>[] = [
            {
                id: "amount",
                field: "amount",
                editable: true,
                parseValue: (value) => Number(value),
            },
        ];
        const grid = new Grid<Row>({ data, columns, getRowId: (row) => row.id });
        const committed: unknown[] = [];
        grid.on("cellEditCommit", (event) => committed.push(event));

        expect(grid.startEdit(1, "amount")).toBe(true);
        grid.updateDraft("25");
        expect(grid.commitEdit()).toBe(true);
        expect(grid.getState().editingCell).toBeNull();
        expect(data[0]?.amount).toBe(10);
        expect(committed).toEqual([
            {
                rowId: 1,
                row: data[0],
                rowIndex: 0,
                columnId: "amount",
                oldValue: 10,
                newValue: 25,
            },
        ]);
    });

    it("keeps an invalid draft active and allows it to be corrected or cancelled", () => {
        const grid = new Grid<Row>({
            data,
            columns: [
                {
                    id: "amount",
                    field: "amount",
                    editable: true,
                    validateValue: (value) => (Number(value) > 0 ? true : "Amount must be positive"),
                },
            ],
            getRowId: (row) => row.id,
        });
        const cancelled: unknown[] = [];
        grid.on("cellEditCancel", (event) => cancelled.push(event));

        expect(grid.startEdit(1, "amount")).toBe(true);
        grid.updateDraft(-2);
        expect(grid.commitEdit()).toBe(false);
        expect(grid.getState().editingCell?.error).toBe("Amount must be positive");
        grid.updateDraft(5);
        expect(grid.getState().editingCell?.error).toBeUndefined();
        grid.cancelEdit();
        expect(grid.getState().editingCell).toBeNull();
        expect(cancelled).toHaveLength(1);
    });

    it("cancels an active edit when the grid rule is disabled", () => {
        const grid = new Grid<Row>({
            data,
            columns: [{ id: "name", field: "name" }],
            getRowId: (row) => row.id,
            editable: true,
        });

        expect(grid.startEdit(1, "name")).toBe(true);
        grid.setEditable(false);

        expect(grid.getState().editingCell).toBeNull();
        expect(grid.isCellEditable(1, "name")).toBe(false);
    });

    it("creates a select editor descriptor with options and an Enter commit handler", () => {
        const options = [
            { value: "draft", label: "Draft" },
            { value: "done", label: "Done" },
        ];
        const column: ColumnLeafDef<Row> = {
            id: "name",
            field: "name",
            editable: true,
            editor: { type: "select", options },
        };
        const grid = new Grid<Row>({
            data,
            columns: [column],
            getRowId: (row) => row.id,
        });
        expect(grid.startEdit(1, "name")).toBe(true);
        const editingCell = grid.getState().editingCell;
        if (!editingCell) throw new Error("Editing state was not created");
        let committed: boolean = false;
        const descriptor = createCellEditorDescriptor(
            column,
            1,
            editingCell,
            (value: unknown): void => {
                grid.updateDraft(value);
            },
            (): void => {
                committed = grid.commitEdit();
            },
        );

        expect(descriptor.type).toBe("select");
        if (descriptor.type !== "select") throw new Error("Select editor descriptor was not created");
        expect(descriptor.options).toEqual(options);
        descriptor.onChange("done");
        descriptor.onEnter?.();
        expect(committed).toBe(true);
    });

    it("keeps a checkbox edit in draft until it is committed", () => {
        const column: ColumnLeafDef<Row> = { id: "locked", field: "locked", editable: true, editor: "checkbox" };
        const grid = new Grid<Row>({ data, columns: [column], getRowId: (row) => row.id });
        const commits: unknown[] = [];
        grid.on("cellEditCommit", (event) => commits.push(event.newValue));
        expect(grid.startEdit(1, "locked")).toBe(true);
        const editingCell = grid.getState().editingCell;
        if (!editingCell) throw new Error("Editing state was not created");
        const descriptor = createCellEditorDescriptor(column, 1, editingCell, (value: unknown) => grid.updateDraft(value), () => grid.commitEdit());
        if (descriptor.type !== "checkbox") throw new Error("Checkbox editor descriptor was not created");

        descriptor.onChange(true);

        expect(commits).toEqual([]);
        expect(grid.getState().editingCell?.draftValue).toBe(true);
        expect(grid.commitEdit()).toBe(true);
        expect(commits).toEqual([true]);
        expect(grid.getState().editingCell).toBeNull();
    });
});
