import type {
    CellRenderParams,
    CheckboxControl,
    ColumnDef,
    ColumnGroupDef,
    ColumnLeafDef,
    Grid,
    GridOptions,
    GridState,
    GroupRowNode,
    GroupRowRenderParams,
    OverlayComponentProps,
    RowId,
    SlotRenderContext,
    UIControlDescriptor,
} from "@omnigrid/core";
import type { Snippet } from "svelte";

/**
 * Content returned by Svelte adapter renderers.
 *
 * A snippet receives the same params as its renderer callback. Components can
 * be composed inside a snippet using normal Svelte markup.
 *
 * @api
 */
export type SvelteRenderable<TParams> = string | number | boolean | null | undefined | Node | CheckboxControl | Snippet<[TParams]>;

/**
 * Svelte-native renderer for a grouped row's group cell.
 *
 * @api
 */
export type SvelteGroupRowRenderer<T> = (params: GroupRowRenderParams<T>) => SvelteRenderable<GroupRowRenderParams<T>>;

/**
 * Svelte-native renderer for an active grid overlay. Supports the props-based
 * callback and the legacy `(payload, state)` callback shape.
 *
 * @api
 */
export type SvelteOverlayRenderer<T> =
    | ((params: OverlayComponentProps<T>) => SvelteRenderable<OverlayComponentProps<T>>)
    | ((payload: unknown, state: GridState<T>) => SvelteRenderable<OverlayComponentProps<T>>);

/**
 * Parameters passed to a Svelte snippet returned by a slot component renderer.
 *
 * @api
 */
export interface SvelteSlotComponentParams<T> {
    /** Framework-agnostic payload stored in the core slot descriptor. */
    payload: unknown;
    /** Current grid API, state snapshot, and slot position. */
    context: SlotRenderContext<T>;
}

/**
 * Svelte-native renderer registered for a headless slot component kind.
 *
 * @api
 */
export type SvelteSlotRenderer<T> = (payload: unknown, context: SlotRenderContext<T>) => SvelteRenderable<SvelteSlotComponentParams<T>>;

/**
 * Registry of Svelte-native renderers for `SlotComponentContent`.
 *
 * @api
 */
export type SvelteSlotComponentRegistry<T> = Record<string, SvelteSlotRenderer<T>>;

/**
 * Viewport context supplied to a Svelte cell or header tooltip renderer.
 *
 * @api
 */
export interface SvelteCellTooltipRenderContext {
    /** Bounds of the truncated cell text or header in viewport coordinates. */
    anchorRect: DOMRectReadOnly;
    /** Pointer position in viewport coordinates, or `null` when unavailable. */
    pointer: { clientX: number; clientY: number } | null;
    /** Whether the truncated content belongs to a data cell or a header. */
    source: "cell" | "header";
    /** Data-cell column identifier; group headers may not have one. */
    columnId?: string;
    /** Resolved side of the anchor after viewport collision handling. */
    placement: "top" | "bottom";
}

/**
 * Props passed to a Svelte snippet returned by a cell tooltip renderer.
 *
 * @api
 */
export interface SvelteCellTooltipParams {
    /** Full text from the truncated cell or header. */
    text: string;
    /** Anchor and pointer details for positioning-aware tooltip content. */
    context: SvelteCellTooltipRenderContext;
}

/**
 * Svelte-native renderer for truncated cell or header text.
 *
 * @api
 */
export type SvelteCellTooltipRenderer = (text: string, context: SvelteCellTooltipRenderContext) => SvelteRenderable<SvelteCellTooltipParams>;

/**
 * Context supplied to a custom renderer for a synthetic TotalRows cell.
 *
 * @api
 */
export interface SvelteTotalCellRenderParams<T> {
    /** Aggregated value for this column. */
    value: unknown;
    /** Column whose aggregate is rendered. */
    column: SvelteColumnLeafDef<T>;
    /** Stable synthetic row ID. */
    id: RowId;
    /** Row position in the processed grid model. */
    index: number;
    /** Synthetic grand-total or group-subtotal row. */
    row: GroupRowNode<T>;
    /** Whether the synthetic row represents the whole grid or a group. */
    totalKind: "grand" | "group";
}

/**
 * Svelte renderer that overrides the regular column renderer for total rows.
 *
 * @api
 */
export type SvelteTotalCellRenderer<T> = (params: SvelteTotalCellRenderParams<T>) => SvelteRenderable<SvelteTotalCellRenderParams<T>>;

/**
 * Parameters passed to a custom Svelte control renderer and its returned snippet.
 *
 * @api
 */
export interface SvelteControlRendererParams {
    /** Framework-agnostic control descriptor supplied by core or a plugin. */
    descriptor: UIControlDescriptor;
    /** Resolves a registered grid icon to a DOM node. */
    resolveIcon: (name: string) => Node | null;
}

/**
 * Svelte-native renderer for one core UI-control kind.
 *
 * @api
 */
export type SvelteControlRenderer = (params: SvelteControlRendererParams) => SvelteRenderable<SvelteControlRendererParams>;

/**
 * Partial map of UI-control kinds to adapter-native overrides.
 *
 * @api
 */
export type SvelteControlRenderers = Partial<Record<UIControlDescriptor["type"], SvelteControlRenderer>>;

/**
 * Leaf column definition with Svelte-native cell and header renderer output.
 *
 * @api
 */
export type SvelteColumnLeafDef<T> = Omit<
    ColumnLeafDef<T>,
    "cellRenderer" | "headerRenderer" | "cellTooltipRenderer" | "cellTooltipClassName" | "totalCellRenderer"
> & {
    /** Returns scalar/DOM content or a Svelte snippet that receives cell params. @api */
    cellRenderer?: (params: CellRenderParams<T>) => SvelteRenderable<CellRenderParams<T>>;
    /** Overrides the regular cell renderer only for TotalRows grand-total and group-subtotal cells. @api */
    totalCellRenderer?: SvelteTotalCellRenderer<T>;
    /** Returns scalar/DOM content or a Svelte snippet that receives the column. @api */
    headerRenderer?: (column: ColumnDef<T>) => SvelteRenderable<ColumnDef<T>>;
    /** Overrides the grid-level renderer for this column's truncated content. @api */
    cellTooltipRenderer?: SvelteCellTooltipRenderer;
    /** Overrides the grid-level class for this column's truncated tooltip. @api */
    cellTooltipClassName?: string;
};

/**
 * Column group definition whose children use Svelte column types.
 *
 * @api
 */
export type SvelteColumnGroupDef<T> = Omit<ColumnGroupDef<T>, "children" | "headerRenderer"> & {
    /** Child columns in this group. @api */
    children: SvelteColumnDef<T>[];
    /** Returns scalar/DOM content or a Svelte snippet that receives the group. @api */
    headerRenderer?: (group: ColumnDef<T>) => SvelteRenderable<ColumnDef<T>>;
};

/**
 * Leaf or grouped column definition accepted by the Svelte adapter.
 *
 * @api
 */
export type SvelteColumnDef<T> = SvelteColumnLeafDef<T> | SvelteColumnGroupDef<T>;

/**
 * Core grid options with renderer callbacks typed for Svelte output.
 *
 * @api
 */
export type SvelteGridOptions<T> = Omit<
    GridOptions<T>,
    "columns" | "defaultColumnDef" | "overlayComponents" | "slotComponents" | "cellTooltipRenderer" | "cellTooltipClassName" | "controlRenderers"
> & {
    /** Svelte-native columns or framework-neutral core definitions. Use adapter types for Svelte renderers. @api */
    columns?: (SvelteColumnDef<T> | ColumnDef<T>)[];
    /** Default leaf-column options. @api */
    defaultColumnDef?: Partial<Omit<SvelteColumnLeafDef<T>, "id" | "header">>;
    /** Svelte-native custom overlay renderers keyed by overlay type or renderer identifier. @api */
    overlayComponents?: Record<string, SvelteOverlayRenderer<T>>;
    /** Svelte-native renderers for components mounted into core slots. @api */
    slotComponents?: SvelteSlotComponentRegistry<T>;
    /** Svelte-native renderer for truncated cell and header content. @api */
    cellTooltipRenderer?: SvelteCellTooltipRenderer;
    /** Additional class applied to truncated cell and header tooltips. @api */
    cellTooltipClassName?: string;
    /** Svelte-native overrides for core UI-control descriptors. @api */
    controlRenderers?: SvelteControlRenderers;
};

/**
 * Sizing behavior accepted by the Svelte grid component.
 *
 * @api
 */
export type GridSizingMode = "fixed" | "fill" | "auto";

/**
 * Inline styles accepted by the Svelte grid. Object styles match React's
 * camelCase CSS property format; CSS strings remain supported for compatibility.
 *
 * @api
 */
type SvelteCSSStyleObject = {
    [Property in keyof CSSStyleDeclaration as CSSStyleDeclaration[Property] extends string ? Property : never]?: string | number | undefined;
} & {
    [Property in `--${string}`]?: string | number | undefined;
};

export type SvelteGridStyle = string | SvelteCSSStyleObject;

type OmniGridPropsBase<T> = Omit<SvelteGridOptions<T>, "onGridReady"> & {
    /** Legacy options object. Direct grid-option props take precedence when both are supplied. @api */
    options?: Omit<SvelteGridOptions<T>, "onGridReady">;
    /** Additional class on the grid root. @api */
    className?: string;
    /** Accessible name of the grid. @default "Data grid" @api */
    ariaLabel?: string;
    /** Additional inline styles; object values use React-compatible CSS property names. @api */
    style?: SvelteGridStyle;
    /** Container border radius in px, scoped to this grid instance. @default 0 @api */
    borderRadius?: number;
    /** Minimum body height in rows when `sizingMode` is `auto`. @default 3 @api */
    minHeight?: number;
    /** Called after the grid DOM is mounted and measured. @api */
    onGridReady?: (grid: Grid<T>) => void;
};

/**
 * Props accepted by the Svelte 5 grid component.
 *
 * @api
 */
export type OmniGridProps<T> = OmniGridPropsBase<T> &
    (
        | {
              /** Controls whether the component uses a fixed, parent-filling, or content-driven height. @default "fill" @api */
              sizingMode: "fixed";
              /** Required when `sizingMode` is `fixed`; pixels or a CSS length. @api */
              height: number | string;
          }
        | {
              /** Controls whether the component uses a fixed, parent-filling, or content-driven height. Auto mode is capped at 600px. @default "fill" @api */
              sizingMode: "fill" | "auto";
              /** Height is not used by fill and auto modes. @api */
              height?: never;
          }
        | {
              /** Infers `fixed` when `height` is provided, otherwise `fill`. @api */
              sizingMode?: undefined;
              /** Providing a height without `sizingMode` selects fixed sizing. @api */
              height?: number | string;
          }
    );
