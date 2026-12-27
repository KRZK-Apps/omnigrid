import type { ReactNode } from "react";

import type { EditCommitContext, SlotRenderContext, UIInputControl } from "@omnigrid/core";

import type { CellRoot } from "./reactRoot.js";
import type { CellTooltipRenderer, ReactGridOptions } from "./reactColumnDef.js";
import type { ControlRenderers } from "./controls/control-registry.js";

export type { ControlRenderers };

/** Tooltip overrides resolved for a particular data column. */
export interface CellTooltipOptions {
    /** Custom renderer for the truncated cell's full text. */
    renderer?: CellTooltipRenderer;
    /** Additional class applied to the tooltip element. */
    className?: string;
}

/**
 * Bridge between the core's headless content and native adapter values.
 * `registry` — registry of React components for `SlotComponentContent`;
 * `context()` — factory for the current render context so providers see
 * up-to-date grid state at render time.
 */
export interface ContentBridge<T> {
    registry: Record<string, (payload: unknown, context: SlotRenderContext<T>) => ReactNode>;
    context: () => SlotRenderContext<T>;
    controlRenderers?: Partial<ControlRenderers>;
}

/** Column within the pool: definition + geometry from the virtual window. */
export type PooledColumn<T> = import("@omnigrid/core").ViewportData<T>["columns"][number];

export interface PooledCellRenderInfo<T> {
    data: T;
    column: import("@omnigrid/core").ColumnLeafDef<T>;
    columnIndex: number;
    rowId: import("@omnigrid/core").RowId;
    rowIndex: number;
    /**
     * Normalized horizontal span of this cell (`1` = plain cell).
     * Span origins render the merged width; covered cells are skipped.
     */
    colSpan: number;
}

export interface PooledRowModifiers {
    ctrlKey: boolean;
    shiftKey: boolean;
}

/**
 * Injected back-channel: the row panel does NOT know about grid/adapter —
 * it only fires these callbacks. This allows the panel to be reused across
 * any adapter with a DOM environment.
 */
export interface PooledRowCallbacks<T> {
    rowHeight: number;
    renderCellContent(info: PooledCellRenderInfo<T>): unknown;
    resolveRowClasses(row: import("@omnigrid/core").PooledRow<T>): string | undefined;
    resolveRowStyle(row: import("@omnigrid/core").PooledRow<T>): import("@omnigrid/core").RowStyle | undefined;
    resolveCellClasses(cellInfo: PooledCellRenderInfo<T>): string | undefined;
    resolveCellFlashTimestamp(cellInfo: PooledCellRenderInfo<T>): number | undefined;
    resolveCellStyle(cellInfo: PooledCellRenderInfo<T>): import("@omnigrid/core").RowStyle | undefined;
    isCellEditable(row: import("@omnigrid/core").PooledRow<T>, column: import("@omnigrid/core").ColumnLeafDef<T>): boolean;
    isCellActive(cellInfo: PooledCellRenderInfo<T>): boolean;
    getAriaRowIndex(rowIndex: number): number;
    getAriaColumnIndex(columnId: string): number;
    onCellFocus(row: import("@omnigrid/core").PooledRow<T>, column: import("@omnigrid/core").ColumnLeafDef<T>): void;
    onCellKeyDown(
        row: import("@omnigrid/core").PooledRow<T>,
        column: import("@omnigrid/core").ColumnLeafDef<T>,
        event: KeyboardEvent,
    ): void;
    onRowClick(row: import("@omnigrid/core").PooledRow<T>, modifiers: PooledRowModifiers): void;
    onRowHover(row: import("@omnigrid/core").PooledRow<T>, hovered: boolean): void;
    onCellClick(row: import("@omnigrid/core").PooledRow<T>, column: import("@omnigrid/core").ColumnLeafDef<T>, modifiers: PooledRowModifiers): void;
    onCellDoubleClick(row: import("@omnigrid/core").PooledRow<T>, column: import("@omnigrid/core").ColumnLeafDef<T>): void;
    createRoot(container: HTMLDivElement): CellRoot;
    onRowHeightChange?(rowIndex: number, height: number): void;
    /**
     * Returns a cheap scalar preview of the cell value, painted synchronously
     * into a blank cell while its first React commit (complex content) is
     * pending — keeps the grid from showing empty cells during fast scroll
     * ("staging" placeholder; React's first commit replaces it entirely).
     * Return `null` to skip staging for this cell.
     *
     * @api
     */
    renderCellPlaceholder?(info: PooledCellRenderInfo<T>): string | null;
}

export interface DebouncedInputProps {
    descriptor: UIInputControl;
}

export interface PopupHostProps<T> {
    grid: import("@omnigrid/core").GridApi<T>;
    controlRenderers?: Partial<ControlRenderers>;
}

export interface UseGridResult<T> {
    grid: import("@omnigrid/core").Grid<T>;
    state: import("@omnigrid/core").GridState<T>;
    viewportData: import("@omnigrid/core").ViewportData<T>;
}

/**
 * Registry of native adapter components for `SlotComponentContent`:
 *   slotComponents={{ ["my-widget"]: (payload, context) => <MyWidget .../> }}
 */
export interface SlotRendererRegistry<T> {
    [kind: string]: (payload: unknown, context: SlotRenderContext<T>) => ReactNode;
}

export type OverlayComponentProps<T> = import("@omnigrid/core").OverlayComponentProps<T>;

export type OverlayComponent<T> =
    import("react").ComponentType<import("@omnigrid/core").OverlayComponentProps<T>> | import("@omnigrid/core").OverlayComponent<T>;

interface GridPropsBase<T> extends Omit<ReactGridOptions<T>, "overlayComponents"> {
    className?: string;
    style?: import("react").CSSProperties;
    /**
     * Called after a cell edit passes parsing and validation. Update the controlled `data` from this callback.
     *
     * @api
     */
    onCellEditCommit?: (event: EditCommitContext<T>) => void;
    /**
     * Accessible name applied to the grid's table.
     *
     * @api
     * @default "Data grid"
     */
    ariaLabel?: string;
    /**
     * Height behavior. Defaults to `fill`, unless `height` is provided without
     * an explicit mode, which selects `fixed`.
     * Fill mode matches the parent's content height, falling back to 300px only
     * when the parent has no height. Auto mode grows to fit its rows up to 600px,
     * then scrolls vertically.
     *
     * @api
     * @default "fill"
     */
    sizingMode?: GridSizingMode;
    /**
     * Explicit height for `fixed` sizing. When provided without `sizingMode`,
     * the grid uses `fixed` sizing.
     *
     * @api
     */
    height?: import("react").CSSProperties["height"];
    /**
     * Minimum grid height in rows in `auto` sizing mode. The viewport will be
     * at least `headerHeight + minHeight * rowHeight` tall so it does not
     * collapse when it has few or no rows. Set to `0` to disable.
     *
     * @api
     * @default 3
     */
    minHeight?: number;
    /**
     * Custom renderer for the full text shown when a cell or header is truncated.
     *
     * @api
     */
    cellTooltipRenderer?: CellTooltipRenderer;
    /**
     * Additional class applied to truncated cell and header tooltips.
     *
     * @api
     */
    cellTooltipClassName?: string;
    slotComponents?: SlotRendererRegistry<T>;
    overlayComponents?: Record<string, import("@omnigrid/core").OverlayComponent<T>>;
    /**
     * Custom control renderers. Keys are control kinds (`text`, `select`, `checkbox`, etc.).
     * Overrides the built-in renderer for that kind; missing keys fall back to defaults.
     *
     * @api
     * @default {}
     */
    controlRenderers?: Partial<ControlRenderers>;
    /**
     * Container border radius in px. Applied as `--omnigrid-border-radius` on
     * the grid root; scoped to this instance, does not affect other grids.
     *
     * @api
     * @default 0
     */
    borderRadius?: number;
}

/**
 * Controls how the grid obtains its height.
 * - `"fill"` (default): fills the parent; uses 300px only when the parent height is zero.
 * - `"fixed"`: uses the required `height` value.
 * - `"auto"`: grows to fit its rows up to 600px, then scrolls vertically.
 *
 * @api
 */
export type GridSizingMode = "fixed" | "fill" | "auto";

/**
 * React adapter props with explicit grid sizing.
 *
 * @api
 */
export type GridProps<T> = GridPropsBase<T> &
    (
        | { sizingMode: "fixed"; height: NonNullable<import("react").CSSProperties["height"]> }
        | { sizingMode: "fill" | "auto"; height?: never }
        | { sizingMode?: undefined; height?: import("react").CSSProperties["height"] }
    );

/**
 * Pre-resolved presentation (classes and inline styles) for a column data body.
 * Evaluated once per column across the dataset, then applied to each rendered cell in O(1).
 *
 * @api
 */
export interface ResolvedColumnPresentation {
    /** Space-separated CSS class names for the column body. */
    classes: string;
    /** Combined inline styles for the column body. */
    style: import("@omnigrid/core").ColumnStyle;
}
