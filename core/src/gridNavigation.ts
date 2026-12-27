/** Keyboard input used to calculate the next active grid-cell coordinates. @api */
export interface GridNavigationContext {
    /** Keyboard key name. */
    key: string;
    /** Current zero-based row index. */
    rowIndex: number;
    /** Current zero-based column index. */
    columnIndex: number;
    /** Number of rows in the displayed row model. */
    rowCount: number;
    /** Number of visible columns. */
    columnCount: number;
    /** Number of rows to move for PageUp and PageDown. */
    pageSize: number;
    /** Whether Shift is pressed. */
    shiftKey?: boolean;
    /** Whether Control is pressed. */
    ctrlKey?: boolean;
    /** Whether Meta is pressed. */
    metaKey?: boolean;
}

/** Target coordinates returned for a recognized navigation key. @api */
export interface GridNavigationTarget {
    /** Zero-based row index. */
    rowIndex: number;
    /** Zero-based column index. */
    columnIndex: number;
}

/** Resolves standard grid navigation keys to a bounded row/column target. @api */
export function getGridNavigationTarget(context: GridNavigationContext): GridNavigationTarget | null {
    const rowCount: number = Math.max(0, Math.floor(context.rowCount));
    const columnCount: number = Math.max(0, Math.floor(context.columnCount));
    if (rowCount === 0 || columnCount === 0) return null;

    const rowIndex: number = Math.min(rowCount - 1, Math.max(0, Math.floor(context.rowIndex)));
    const columnIndex: number = Math.min(columnCount - 1, Math.max(0, Math.floor(context.columnIndex)));
    const lastRow: number = rowCount - 1;
    const lastColumn: number = columnCount - 1;
    const modified: boolean = Boolean(context.ctrlKey || context.metaKey);
    let targetRow: number = rowIndex;
    let targetColumn: number = columnIndex;

    switch (context.key) {
        case "ArrowUp":
            targetRow = modified ? 0 : Math.max(0, rowIndex - 1);
            break;
        case "ArrowDown":
            targetRow = modified ? lastRow : Math.min(lastRow, rowIndex + 1);
            break;
        case "ArrowLeft":
            targetColumn = modified ? 0 : Math.max(0, columnIndex - 1);
            break;
        case "ArrowRight":
            targetColumn = modified ? lastColumn : Math.min(lastColumn, columnIndex + 1);
            break;
        case "Home":
            if (modified) targetRow = 0;
            targetColumn = 0;
            break;
        case "End":
            if (modified) targetRow = lastRow;
            targetColumn = lastColumn;
            break;
        case "PageUp":
            targetRow = Math.max(0, rowIndex - Math.max(1, Math.floor(context.pageSize)));
            break;
        case "PageDown":
            targetRow = Math.min(lastRow, rowIndex + Math.max(1, Math.floor(context.pageSize)));
            break;
        case "Tab": {
            const cellCount: number = rowCount * columnCount;
            const currentIndex: number = rowIndex * columnCount + columnIndex;
            const nextIndex: number = (currentIndex + (context.shiftKey ? -1 : 1) + cellCount) % cellCount;
            targetRow = Math.floor(nextIndex / columnCount);
            targetColumn = nextIndex % columnCount;
            break;
        }
        default:
            return null;
    }

    return { rowIndex: targetRow, columnIndex: targetColumn };
}
