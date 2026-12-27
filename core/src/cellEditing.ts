import type { CellEditorConfig, CellEditorType, ColumnLeafDef, EditingCell, RowId } from "./types.js";
import type { UIControlDescriptor } from "./ui.js";

/** Resolves the configured editor or infers one from the current cell value. @api */
export function getCellEditorType<T>(column: ColumnLeafDef<T>, value: unknown): CellEditorType {
    const editor: CellEditorConfig | undefined = column.editor;
    if (editor !== undefined) return typeof editor === "string" ? editor : editor.type;
    if (typeof value === "boolean") return "checkbox";
    if (typeof value === "number") return "number";
    if (value instanceof Date) return "date";
    return "text";
}

/**
 * Creates a framework-agnostic control descriptor for a cell editor.
 * @param column - Column being edited.
 * @param rowId - Stable row identifier.
 * @param editingCell - Current draft and initial value.
 * @param onChange - Updates the core edit draft.
 * @param onCommit - Commits the active edit session.
 * @returns Descriptor rendered by the adapter's shared control renderer.
 * @api
 */
export function createCellEditorDescriptor<T>(
    column: ColumnLeafDef<T>,
    rowId: RowId,
    editingCell: EditingCell,
    onChange: (value: unknown) => void,
    onCommit: () => void,
): UIControlDescriptor {
    const editor: CellEditorConfig | undefined = column.editor;
    const type: CellEditorType = getCellEditorType(column, editingCell.initialValue);
    const id: string = `omnigrid-cell-editor-${encodeURIComponent(String(rowId))}-${encodeURIComponent(column.id)}`;
    const ariaLabel: string = `Edit ${column.header ?? column.id}`;
    const className: string = "omnigrid-cell-editor-control";
    const ariaInvalid: boolean = editingCell.error !== undefined;

    switch (type) {
        case "text":
            return {
                id,
                type,
                value: String(editingCell.draftValue ?? ""),
                ariaLabel,
                ariaInvalid,
                className,
                onChange,
                onEnter: onCommit,
            };
        case "number":
            return {
                id,
                type,
                value: String(editingCell.draftValue ?? ""),
                ariaLabel,
                ariaInvalid,
                className,
                onChange: (value: string): void => onChange(value === "" ? null : Number(value)),
                onEnter: onCommit,
            };
        case "date":
            return {
                id,
                type,
                value: getEditorDateValue(editingCell.draftValue),
                ariaLabel,
                ariaInvalid,
                className,
                onChange: (value: string): void => {
                    if (!value) {
                        onChange(null);
                    } else if (editingCell.initialValue instanceof Date) {
                        onChange(new Date(`${value}T00:00:00`));
                    } else {
                        onChange(value);
                    }
                },
                onEnter: onCommit,
            };
        case "checkbox":
            return {
                id,
                type,
                checked: Boolean(editingCell.draftValue),
                ariaLabel,
                ariaInvalid,
                className,
                onChange,
            };
        case "select":
            return {
                id,
                type,
                value: String(editingCell.draftValue ?? ""),
                options: typeof editor === "object" ? editor.options : [],
                ariaLabel,
                ariaInvalid,
                className,
                onChange,
                onEnter: onCommit,
            };
    }
}

function getEditorDateValue(value: unknown): string {
    if (!(value instanceof Date)) return String(value ?? "");
    const year: string = String(value.getFullYear()).padStart(4, "0");
    const month: string = String(value.getMonth() + 1).padStart(2, "0");
    const day: string = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}
