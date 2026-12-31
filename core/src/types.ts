import type { FilterCondition, FilterModel, FilterOperator } from "./filtering.js";
import type { GridActionRegistry } from "./actions.js";
import type { IconRegistry } from "./icons.js";
import type { OverlayOptions, OverlayState, OverlayType } from "./overlays.js";
import type { DataPipeline, PipelineProcessor, PipelineRunOptions, PipelineStage } from "./pipeline.js";
import type { SlotManager } from "./slots.js";
import type { StateUpdater } from "./store.js";
import type { UISelectOption, UIPopupAnchor, UIPopupDescriptor } from "./ui.js";

export type { PipelineProcessor, PipelineStage } from "./pipeline.js";

export type RowId = string | number;
export type SortDirection = "asc" | "desc";
export type CellAlign = "left" | "center" | "right";
export type DataProcessor<T> = (data: T[]) => T[];

/** Scope used when resolving leaf descendants of a composite row. @api */
export type RowHierarchyScope = "all" | "filtered";

/**
 * Generic hierarchy capability provided by a row-model plugin.
 * Returns leaf row IDs for composite rows, or `undefined` when the ID is a leaf.
 *
 * @api
 */
export interface RowHierarchy<T> {
    /**
     * Resolves the leaf rows represented by a row ID.
     * @param rowId - Row or composite-row identifier.
     * @param scope - Whether filtered-out descendants are included.
     * @returns Leaf row IDs, an empty array for an empty composite row, or `undefined` for a leaf.
     * @api
     */
    getLeafRowIds(rowId: RowId, scope: RowHierarchyScope): readonly RowId[] | undefined;
}

/**
 * Generic selection capability exposed by a row-selection plugin.
 * @api
 */
export interface RowSelection {
    /** Returns the IDs of all currently selected rows. */
    getSelectedRowIds(): readonly RowId[];
}

/**
 * Nature of the values stored in a column.
 *
 * It describes the data itself — never the filter UI. Used for sorting,
 * formatting and to pick the default filter type of a column (a `number`
 * column gets the numeric filter, and so on).
 *
 * @api
 */
export type ColumnDataType = "text" | "number" | "date" | "boolean";

/**
 * Kind of filter UI rendered for a column.
 *
 * - `text` / `number` / `date` — single value input with an operator drop-down;
 * - `boolean` — All / Yes / No switch;
 * - `set` — checklist of the distinct values of the column;
 * - `custom` — filter registered by a third-party plugin.
 *
 * @api
 */
export type ColumnFilterType = "text" | "number" | "date" | "boolean" | "set" | "custom";

/**
 * Row identity and position metadata passed to row-aware callbacks.
 *
 * `RowNode` is a lightweight view over a single processed row: the stable
 * `id` (from `getRowId`), the zero-based `index` in the processed dataset,
 * the raw `data` object, and optional grouping context.
 *
 * @api
 */
export interface RowNode<T> {
    /** Stable row identifier (from `getRowId`, defaults to row index). */
    id: RowId;
    /** Zero-based index of the row in the processed dataset. */
    index: number;
    /** Raw row data object. */
    data: T;
    /** Whether this row represents a collapsed single-child group. */
    isCollapsedGroup?: boolean;
    /** Immediate parent group and its acyclic child context, when grouped. */
    parentGroup?: RowGroupContext<T>;
}

/** UI surfaces that can display actions contributed by grid plugins. @api */
export type GridActionSurface = "toolbar" | "contextMenu";

/** Context supplied to a registered action when it is invoked. @api */
export interface GridActionContext<T> {
    /** Grid instance that owns the action. */
    api: GridApi<T>;
    /** UI surface that invoked the action. */
    surface: GridActionSurface;
    /** Row associated with a row or cell context menu, when available. */
    row?: T;
    /** Stable row ID associated with the action, when available. */
    rowId?: RowId;
    /** Column ID associated with a cell context menu, when available. */
    columnId?: string;
}

/**
 * UI-independent command contributed by a plugin and rendered by one or more
 * action surfaces.
 * @api
 */
export interface GridAction<T> {
    /** Stable ID unique within the grid instance. */
    id: string;
    /** User-facing action label. */
    label: string;
    /** Optional icon name resolved through the grid icon registry. */
    icon?: string;
    /** Surfaces that may render the action. */
    surfaces: GridActionSurface[];
    /** Lower values render first. @default 0 */
    priority?: number;
    /** Optional group name used by UI surfaces to organize actions. */
    group?: string;
    /** Whether the action is currently available in the supplied context. */
    isEnabled?: (context: GridActionContext<T>) => boolean;
    /** Executes the action. */
    run: (context: GridActionContext<T>) => void;
}

/** Aggregation function applied to column values within a group. */
export type AggregationFunc<T = unknown> = (values: unknown[]) => unknown;

/** Resolved aggregation callback registered with the grid grouping engine. */
export type ResolvedAggregationFunc<T = unknown> = AggregationFunc<T>;

/**
 * A group (aggregated) row produced by the Row Grouping engine.
 *
 * `id` is a stable path such as `"Region:Europe/Country:France"`. `key` is the
 * group value at this level (e.g. `"Europe"`), `level` is the nesting depth
 * (0 = outermost), and `expanded` reflects whether its children are visible in
 * the flattened output. `aggregations` holds pre-computed per-column
 * aggregates (sum, avg, min, max, count, ...).
 *
 * @api
 */
export interface GroupRowNode<T> {
    type: "group";
    /** Stable path identifying the group, e.g. "Region:Europe/Country:France". */
    id: string;
    /** Column field this group levels on. */
    field: string;
    /** Group value at this level, e.g. "Europe". */
    key: string;
    /** Nesting depth (0 = outermost group level). */
    level: number;
    /** Whether the group's children are currently visible in the flat output. */
    expanded: boolean;
    /** Total number of descendant leaf rows in this group. */
    childrenCount: number;
    /** Pre-computed per-column aggregates, keyed by column id. */
    aggregations: Record<string, unknown>;
    /** Hides this expanded group's inline aggregate cells when subtotals are rendered separately. */
    suppressAggregations?: boolean;
    /** Child nodes (sub-groups and leaf rows). */
    children: TreeRowNode<T>[];
    /** Marks a synthetic total row instead of an expandable group header. */
    totalKind?: "grand" | "group";
    /** Group ID represented by a synthetic group-total row. */
    totalGroupId?: string;
    /** Display label for a synthetic total row. */
    totalLabel?: string;
}

/**
 * Context passed to a custom group row renderer (`groupRowRenderer`).
 *
 * @api
 */
export interface GroupRowRenderParams<T> {
    /** The group node being rendered. */
    node: GroupRowNode<T>;
    /** The column the group cell belongs to. */
    column: ColumnLeafDef<T>;
    /** Stable row id of the group. */
    id: RowId;
    /** Zero-based index in the processed dataset. */
    index: number;
    /** The grid API instance. */
    api: GridApi<T>;
    /** Current grid state. */
    state: GridState<T>;
}

/**
 * Custom renderer for group rows. May return any headless content accepted by
 * the active UI adapter (string, number, ReactNode, slot node, ...).
 *
 * @api
 */
export type GroupRowRenderer<T> = (params: GroupRowRenderParams<T>) => unknown;

/**
 * A leaf (data) row produced by the Row Grouping engine.
 *
 * Wraps a single raw data row together with the group it belongs to and its
 * depth in the group hierarchy.
 *
 * @api
 */
export interface DataRowNode<T> {
    type: "leaf";
    /** Stable row identifier (from `getRowId`). */
    id: RowId;
    /** Raw row data object. */
    data: T;
    /** Nesting depth (equals the number of group levels). */
    level: number;
    /** The group this row belongs to. */
    parent: GroupRowNode<T>;
    /** A cycle-free snapshot of the immediate parent group and its children. */
    parentGroup?: RowGroupContext<T>;
    /**
     * Set when this leaf row is displayed as a collapsed single-child group
     * (`collapseSingleChildGroups: true`). Contains the grouping field, value,
     * and hierarchy level to display instead of the row's own field value.
     */
    collapsedGroup?: { field: string; key: string; level: number };
}

/** A row in the flattened grouped output — either a group or a data row. */
export type TreeRowNode<T> = GroupRowNode<T> | DataRowNode<T>;

/** Decorates grouped row models with plugin-contributed rows. */
export type GroupedRowProcessor<T> = (rows: readonly TreeRowNode<T>[]) => TreeRowNode<T>[];

/** A row rendered in the grid's fixed bottom overlay, outside scroll virtualization. */
export interface PinnedBottomRow<T> {
    /** Synthetic group-shaped row rendered with normal column geometry. */
    row: GroupRowNode<T>;
    /** Top offset relative to the row-body viewport. */
    offset: number;
    /** Index of this logical row in the flattened model. */
    rowIndex?: number;
}

/** Resolves fixed bottom rows for the current viewport without mutating row data. */
export type PinnedBottomRowProvider<T> = (context: {
    rows: readonly TreeRowNode<T>[];
    scrollTop: number;
    viewportHeight: number;
    /** Viewport height below the grid headers, where pinned rows are rendered. */
    bodyViewportHeight: number;
    rowHeight: number;
}) => PinnedBottomRow<T>[];

/**
 * A direct child in a cycle-free row group context.
 *
 * Leaf snapshots omit their parent references; nested groups retain their
 * own child contexts.
 *
 * @api
 */
export type RowGroupContextChild<T> = RowGroupContext<T> | Omit<DataRowNode<T>, "parent" | "parentGroup">;

/**
 * A snapshot of a group and its immediate children, including nested groups
 * and leaf snapshots without parent back-references.
 *
 * @api
 */
export type RowGroupContext<T> = Omit<GroupRowNode<T>, "children"> & {
    /** Immediate subgroup contexts and parent-free leaf snapshots. */
    children: RowGroupContextChild<T>[];
};

/**
 * Context passed to the `colSpan` resolver of a column.
 *
 * Mirrors the data-bearing fields of `RowNode` plus the column being
 * evaluated, so span decisions can depend on row values, row position,
 * or column identity.
 *
 * @api
 */
export interface CellSpanningParams<T> {
    /** Raw row data object. */
    data: T;
    /** Row identity and position metadata. */
    node: RowNode<T>;
    /** Column definition being evaluated for spanning. */
    column: ColumnLeafDef<T>;
}

/**
 * Horizontal span declared on a leaf column.
 *
 * A static number merges that many consecutive visible columns starting at
 * the current column; a function computes the span per row from
 * `CellSpanningParams`. Values are normalized to integers `>= 1`
 * (`1` = no spanning, the default).
 *
 * @api
 */
export type ColSpanDef<T> = number | ((params: CellSpanningParams<T>) => number);

/**
 * Normalized horizontal span of a single body cell.
 *
 * Produced per visible row by `getRowSpans`: `span` is the merged width in
 * columns (`1` = plain cell), `covered` marks cells hidden underneath a span
 * started at an earlier column.
 *
 * @api
 */
export interface CellSpan {
    /** Merged width in visible columns (`1` = no spanning). */
    span: number;
    /** Whether this cell is covered by a span that starts to its left. */
    covered: boolean;
}

/**
 * Per-row span layout for one pin group of the body.
 *
 * `spans` is indexed by position in the visible leaf group: `spans[i]`
 * describes the cell at that leaf for this row. `widths[i]` / `offsets[i]`
 * are the aggregated pixel geometry — the `left` of a span origin and the
 * summed width of the `span` covered columns.
 *
 * @api
 */
export interface RowSpanLayout {
    /** Per-leaf span descriptors, indexed by position in the pin group. */
    spans: CellSpan[];
    /** Aggregated pixel width per leaf (span origins carry the summed width). */
    widths: number[];
    /** Pixel `left` per leaf (span origins align with the starting column). */
    offsets: number[];
}
/**
 * Context passed to every row-level callback (`getRowStyle`, `getRowClass`,
 * `rowClassRules`, `checkboxDisabled`, ...).
 *
 * `rowType` distinguishes ordinary data rows from synthetic group rows.
 * Leaf rows also report whether they represent a collapsed single-child group
 * and include their immediate parent group context when grouping is active.
 * Group rows do not have raw row data.
 *
 * @api
 */
export type RowRenderParams<T> =
    | (RowNode<T> & { rowType: "leaf" })
    | { id: RowId; index: number; rowType: "group"; data?: never; isCollapsedGroup?: false; parentGroup?: never };

export interface RowStyle {
    [property: string]: string | number | undefined;
}

/**
 * Dynamic rules for assigning CSS classes to rows.
 *
 * The key is the CSS class name, the value is a predicate that receives row
 * parameters (`RowRenderParams`) and returns `true` when the class should be
 * applied. Rules are dynamic: re-evaluated on every viewport commit and
 * applied in batch to all visible rows at once.
 */
export type RowClassRules<T> = Record<string, (params: RowRenderParams<T>) => boolean>;

/**
 * Context passed to every cell-level callback (`cellRenderer`, `getCellStyle`,
 * `cellClass`, `getCellClass`, `cellClassRules`).
 *
 * Shape is the same for all of them. `value` is populated when the engine
 * renders the cell content (`cellRenderer`); the style / class resolution
 * passes may omit it (marks are `value?: unknown` to avoid computing the
 * per-cell value on every presentation pass).
 */
export interface CellRenderParams<T> {
    id: RowId;
    index: number;
    data: T;
    column: ColumnLeafDef<T>;
    value?: unknown;
    /** Whether the cell was recently updated and is currently flashing. */
    isFlashed?: boolean;
    /** Timestamp (ms) when the flash started; used by adapters to restart CSS animation on re-flash. */
    flashTimestamp?: number;
}

export type CellClassRules<T> = Record<string, (params: CellRenderParams<T>) => boolean>;

/** Context used to determine whether a cell may be edited. @api */
export interface CellEditabilityContext<T> {
    /** Row containing the cell. */
    row: T;
    /** Current raw cell value. */
    value: unknown;
    /** Zero-based index in the processed dataset. */
    rowIndex: number;
    /** Leaf column definition. */
    column: ColumnLeafDef<T>;
}

/** A static or row-aware cell editability rule. @api */
export type EditablePredicate<T> = boolean | ((context: CellEditabilityContext<T>) => boolean);

/** Current edit session for one cell. @api */
export interface EditingCell {
    /** Stable row identifier. */
    rowId: RowId;
    /** Column identifier. */
    columnId: string;
    /** Zero-based index in the processed dataset when editing began. */
    rowIndex: number;
    /** Cell value when editing began. */
    initialValue: unknown;
    /** Uncommitted editor value. */
    draftValue: unknown;
    /** Validation message for the current draft, if any. */
    error?: string;
}

/** Active grid cell, distinct from a cell that is currently being edited. @api */
export interface ActiveCell {
    /** Zero-based row index in the displayed row model. */
    rowIndex: number;
    /** Column identifier. */
    columnId: string;
}

/** Payload emitted when a cell edit is committed. @api */
export interface EditCommitContext<T> {
    /** Stable row identifier. */
    rowId: RowId;
    /** Row at commit time. */
    row: T;
    /** Zero-based index in the processed dataset at commit time. */
    rowIndex: number;
    /** Column identifier. */
    columnId: string;
    /** Value before editing. */
    oldValue: unknown;
    /** Parsed value submitted by the editor. */
    newValue: unknown;
}

/** Built-in editor kind available to a leaf column. @api */
export type CellEditorType = "text" | "number" | "date" | "checkbox" | "select";

/** Built-in editor configuration; select editors require their option list. @api */
export type CellEditorConfig = Exclude<CellEditorType, "select"> | { type: "select"; options: UISelectOption[] };

/**
 * Inline styles applied to all cells in a column.
 *
 * @api
 */
export interface ColumnStyle {
    [property: string]: string | number | undefined;
}

/**
 * Context passed to column-level presentation callbacks (`getColumnStyle`,
 * `getColumnClass`, `columnClassRules`).
 *
 * Evaluated once per column across the dataset rather than per individual cell.
 *
 * @api
 */
export interface ColumnStyleParams<T> {
    /** The leaf column definition being evaluated. */
    column: ColumnLeafDef<T>;
    /** All visible/filtered values for this column. */
    values: any[];
    /** The grid API instance. */
    api: GridApi<T>;
    /** Current grid state. */
    state: GridState<T>;
}

/**
 * Dynamic rules for assigning CSS classes to a column as a whole.
 *
 * @api
 */
export type ColumnClassRules<T> = Record<string, (params: ColumnStyleParams<T>) => boolean>;

/**
 * Context passed to leaf header presentation callbacks.
 *
 * @api
 */
export interface HeaderRenderParams<T> {
    /** The leaf column definition being rendered. */
    column: ColumnLeafDef<T>;
    /** Zero-based index of the leaf column in the visible layout. */
    index?: number;
}

/** Position of a plugin-contributed element in a leaf column header. @api */
export type ColumnHeaderExtensionPosition = "start" | "end" | "overlay";

/**
 * A headless element contributed to every leaf column header by a plugin.
 *
 * The active adapter renders the returned content alongside the built-in
 * header label and controls. Extensions are ordered by ascending priority;
 * equal priorities retain registration order.
 *
 * @api
 */
export interface ColumnHeaderExtension<T> {
    /** Unique identifier within the grid instance. */
    id: string;
    /** Header region for the contributed content. Defaults to `"end"`. */
    position?: ColumnHeaderExtensionPosition;
    /** Lower values render first. Defaults to `0`. */
    priority?: number;
    /** Returns headless content accepted by the active adapter. */
    render: (params: HeaderRenderParams<T>) => unknown;
}

/**
 * Inline styles applied to a column or group header.
 *
 * @api
 */
export interface HeaderStyle {
    [property: string]: string | number | undefined;
}

/**
 * Dynamic rules for assigning CSS classes to a leaf column header.
 *
 * @api
 */
export type HeaderClassRules<T> = Record<string, (params: HeaderRenderParams<T>) => boolean>;

/**
 * Context passed to column group header presentation callbacks.
 *
 * @api
 */
export interface HeaderGroupRenderParams<T> {
    /** The column group definition being rendered. */
    group: ColumnGroupDef<T>;
    /** Alias for `group` providing uniform access to the column definition. */
    column: ColumnGroupDef<T>;
    /** Depth of the group in the stacked header hierarchy (0 = topmost). */
    depth?: number;
    /** Number of leaf columns spanned by this group segment. */
    columnCount?: number;
}

/**
 * Dynamic rules for assigning CSS classes to a column group header.
 *
 * @api
 */
export type HeaderGroupClassRules<T> = Record<string, (params: HeaderGroupRenderParams<T>) => boolean>;

export interface CheckboxRenderParams {
    checked: boolean;
    indeterminate: boolean;
    disabled: boolean;
    ariaLabel: string;
    onChange: (event: { shiftKey: boolean; ctrlKey: boolean }) => void;
}

export interface CheckboxControl extends CheckboxRenderParams {
    type: "@omnigrid/checkbox";
}

interface BaseColumnDef<T> {
    /** Stable identifier used by the grid and plugins. */
    id: string;
    /** Text displayed in the column header. Omitted explicit headers are blank; inferred columns generate their header. @api */
    header?: string;
    /** Pins the column to a horizontal edge of the grid. */
    pinned?: "left" | "right";
    /** Keeps this column or group at the start of the column order. @api */
    lockPosition?: "start";
    /** Whether this column may be resized by the resize plugin. */
    resizable?: boolean;
    /** Whether this column can be moved by a column drag-and-drop plugin. @default false @api */
    movable?: boolean;
    /**
     * Custom renderer for the primary content of this column's header.
     * Adapter controls and plugin extensions are rendered alongside it.
     * @api
     */
    headerRenderer?: (column: ColumnDef<T>) => unknown;
    /**
     * Whether this column participates in the global quick filter. Defaults to true.
     * Columns with `searchable: false` are completely ignored by the global quick filter.
     * @default true
     * @api
     */
    searchable?: boolean;
    /** Horizontal alignment of header content. Uses the same values as `align`. @api */
    headerAlign?: CellAlign;
}

export interface ColumnLeafDef<T> extends BaseColumnDef<T> {
    /** Row property used as the cell value source. */
    field?: keyof T | string;
    /** Hides this column without removing it from the column definitions. */
    hidden?: boolean;
    /** Relative width factor used to distribute available space. */
    flex?: number;
    /** Fixed column width in pixels. */
    width?: number;
    /** Minimum column width in pixels. */
    minWidth?: number;
    /** Maximum column width in pixels. */
    maxWidth?: number;
    /** Whether this column can be sorted. */
    sortable?: boolean;
    /** Horizontal alignment of cell content. */
    align?: CellAlign;
    /** Enables automatic text wrapping instead of ellipsis truncation. @default false @api */
    wrapText?: boolean;
    /**
     * Maximum number of visible lines for wrapped cell content. Cells exceeding
     * this limit are truncated and can reveal their full text in the React adapter tooltip.
     * Requires `wrapText: true`.
     *
     * @api
     */
    maxLines?: number;
    /** Aggregation function used when this column is inside a group. */
    aggFunc?: AggregationFunc<T> | string;
    /**
     * Controls whether the cell keeps the theme's internal padding or lets
     * custom content fill the cell.
     * - `"normal"` (default): preserves the theme padding.
     * - `"flush"`: removes the cell padding and stretches custom content to fill the cell.
     * @default "normal"
     * @api
     */
    cellLayout?: "normal" | "flush";
    /** Initial sort direction used by SortingPlugin. */
    sortState?: SortDirection;
    /** 1-based sort priority, set only while multiple columns are sorted. */
    sortIndex?: number;
    /** Compares values for this column, overriding the sorting plugin default. */
    comparator?: (left: unknown, right: unknown, column: ColumnLeafDef<T>) => number;
    /**
     * Horizontal cell merging declared on the column.
     *
     * A static number merges that many consecutive visible columns starting
     * at this column; a function computes the span per row from
     * `CellSpanningParams`. Normalized to an integer `>= 1` (`1` = no merge).
     * Spans are clipped to the visible leaf layout (pinned groups never
     * merge) and covered cells are skipped during rendering.
     *
     * @default 1
     * @api
     */
    colSpan?: ColSpanDef<T>;
    /** Prevents clicks in this column's cells from triggering row-click behavior. */
    stopRowClick?: boolean;
    /** Prevents clicks on this column's header from triggering header-click behavior. */
    stopHeaderClick?: boolean;
    /** Computes the cell value from the row; takes precedence over `field`. */
    valueGetter?: (row: T) => unknown;
    /**
     * Whether this column is editable. Takes precedence over grid-level
     * `editable`; valueGetter-only columns remain read-only.
     * @default false
     * @api
     */
    editable?: EditablePredicate<T>;
    /** Built-in editor; defaults to the current value's type. Select editors include their options. @api */
    editor?: CellEditorConfig;
    /** Converts the editor draft into the value stored by the host. @api */
    parseValue?: (value: unknown, row: T) => unknown;
    /** Returns `true`/`null` for valid input, or a message to keep editing. @api */
    validateValue?: (value: unknown, row: T) => string | true | null;
    /** Formats the raw cell value for display. */
    valueFormatter?: (value: unknown) => string;
    /** Replaces the default cell content with custom content. */
    cellRenderer?: (params: CellRenderParams<T>) => unknown;
    /** Set to `false` to prevent this column from flashing when grid-level `cellFlash` is enabled. @default true */
    cellFlash?: boolean;
    /** Static inline styles applied to cells in this column. */
    cellStyle?: RowStyle;
    /** Computes inline styles for each rendered cell. */
    getCellStyle?: (params: CellRenderParams<T>) => RowStyle | undefined;
    /** Static CSS class applied to cells in this column. */
    cellClass?: string | ((params: CellRenderParams<T>) => string | undefined);
    /** Computes a CSS class for each rendered cell. */
    getCellClass?: (params: CellRenderParams<T>) => string | undefined;
    /** Maps CSS class names to predicates evaluated for each rendered cell. */
    cellClassRules?: CellClassRules<T>;
    /** Computes inline styles for the entire column body once per column evaluation across dataset. */
    getColumnStyle?: (params: ColumnStyleParams<T>) => ColumnStyle | undefined;
    /** Computes a CSS class for the entire column body across dataset. */
    getColumnClass?: (params: ColumnStyleParams<T>) => string | undefined;
    /** Maps CSS class names to predicates evaluated once for the entire column body across dataset. */
    columnClassRules?: ColumnClassRules<T>;
    /** Static inline styles applied to the leaf header cell of this column. */
    headerStyle?: HeaderStyle;
    /** Computes inline styles for the leaf header cell of this column. */
    getHeaderStyle?: (params: HeaderRenderParams<T>) => HeaderStyle | undefined;
    /** Static CSS class or resolver applied to the leaf header cell of this column. */
    headerClass?: string | ((params: HeaderRenderParams<T>) => string | undefined);
    /** Computes a CSS class for the leaf header cell of this column. */
    getHeaderClass?: (params: HeaderRenderParams<T>) => string | undefined;
    /** Maps CSS class names to predicates evaluated for the leaf header cell of this column. */
    headerClassRules?: HeaderClassRules<T>;
}

export interface ColumnGroupDef<T> extends BaseColumnDef<T> {
    /** Child column definitions nested under this group. */
    children: ColumnDef<T>[];
    /** Allows users to collapse and expand this group. */
    collapsible?: boolean;
    /** Whether this group starts expanded when it is collapsible. */
    defaultExpanded?: boolean;
    /** Static inline styles applied to this group header cell. */
    headerStyle?: HeaderStyle;
    /** Computes inline styles for this group header cell. */
    getHeaderStyle?: (params: HeaderGroupRenderParams<T>) => HeaderStyle | undefined;
    /** Static CSS class or resolver applied to this group header cell. */
    headerClass?: string | ((params: HeaderGroupRenderParams<T>) => string | undefined);
    /** Computes a CSS class for this group header cell. */
    getHeaderClass?: (params: HeaderGroupRenderParams<T>) => string | undefined;
    /** Maps CSS class names to predicates evaluated for this group header cell. */
    headerClassRules?: HeaderGroupClassRules<T>;
}

/** Leaf or grouped column definition accepted by the grid. */
export type ColumnDef<T> = ColumnLeafDef<T> | ColumnGroupDef<T>;

/**
 * Position at which a dragged column is dropped relative to its target.
 *
 * @api
 */
export type ColumnDropPosition = "before" | "after";

/**
 * Properties inherited by leaf columns unless overridden by the column.
 *
 * @api
 */
export type DefaultColumnDef<T> = Partial<Omit<ColumnLeafDef<T>, "id" | "header">>;

/**
 * Props supplied to a framework-specific overlay renderer.
 *
 * @api
 */
export interface OverlayComponentProps<T> {
    /** The active overlay state. */
    type: OverlayType;
    /** Optional display text override. */
    message?: string;
    /** Custom overlay payload. */
    payload?: unknown;
    /** Latest public grid state. */
    state: GridState<T>;
}

/**
 * Framework-neutral custom overlay renderer.
 *
 * @api
 */
export type OverlayComponent<T> =
    ((props: OverlayComponentProps<T>) => unknown) | ((payload: unknown, state: GridState<T>) => unknown);

/**
 * Options for a single row-height update.
 *
 * @api
 */
export interface RowHeightUpdateOptions {
    /**
     * Whether the grid applies the scroll anchoring correction itself.
     * Set to `false` when the adapter wants to defer the correction — e.g.
     * while the user is actively scrolling, where a scrollTop jump fights
     * the user's input. The returned correction stays valid either way.
     * @default true
     */
    anchor?: boolean;
    /**
     * Whether the grid notifies its Store subscribers about the change.
     *
     * The row heights are NOT part of the grid state — the notification only
     * re-renders the host framework. Adapters that update the row geometry
     * imperatively (the DOM pool) can opt out: a re-render per measured row
     * starves the frame budget while the user scrolls, and the grid then
     * lags behind the native scroll position.
     * @default true
     */
    notify?: boolean;
}

/**
 * Structural grid metrics that can be updated at runtime.
 *
 * These drive both the virtualizer geometry (row height, total scroll height)
 * and the rendered layout, so a single update keeps the scroll math and the
 * DOM in sync — e.g. when a theme scales the whole grid proportionally.
 *
 * @api
 */
export interface GridMetrics {
    /**
     * Base row height (px) for fixed-height grids. Scaled/derived values
     * (font size, paddings) live in CSS via `--omnigrid-scale`; this is the
     * single source of truth the virtualizer uses for row geometry.
     */
    rowHeight?: number;
    /**
     * Base height in pixels for each header row. `null` restores the default
     * behavior, where header rows follow `rowHeight`.
     */
    headerRowHeight?: number | null;
    /**
     * Theme scale coefficient (1 = 100%). Core stores it and derives
     * `rowHeight = Math.round(baseRowHeight * scale)` so the virtualizer
     * geometry and the CSS tokens stay consistent. Each grid instance owns
     * its own scale — it does not leak to other grids on the page.
     * @default 1
     */
    scale?: number;
}

/**
 * Built-in formatting modes for headers inferred from row fields.
 * @api
 */
export type AutoColumnHeaderMode = "as-is" | "title-case";

export interface GridOptions<T> {
    /** Row data; omitted or null means an initial load is pending. */
    data?: T[] | null;
    /**
     * Column definitions. When omitted, the core infers columns from the first
     * row and waits for data if the initial dataset is empty. The inferred
     * schema stays fixed; call `setColumns` to change it afterward. Pass `[]`
     * to explicitly disable inference.
     * @api
     */
    columns?: ColumnDef<T>[];
    /**
     * Formatting mode for headers of columns inferred by the core. Defaults
     * to `as-is`; `title-case` splits camel-case field names into words and
     * capitalizes each word. Ignored when `columns` is provided.
     * @default as-is
     * @api
     */
    autoColumnHeaderMode?: AutoColumnHeaderMode;
    /**
     * Custom formatter for headers of inferred columns. Takes precedence over
     * `autoColumnHeaderMode` when provided. Ignored when `columns` is provided.
     * @api
     */
    getColumnHeader?: (field: string) => string;
    /** Properties applied to every leaf column unless overridden. @api */
    defaultColumnDef?: DefaultColumnDef<T>;
    /**
     * Whether cells are editable when their column does not define `editable`.
     * Cells default to read-only, and valueGetter-only columns cannot be edited.
     * @default false
     * @api
     */
    editable?: EditablePredicate<T>;
    /** Returns a stable row ID; defaults to the row's current index. Use a stable ID to preserve row identity when rows are reordered. */
    getRowId?: (row: T, index: number) => RowId;
    /**
     * Base row height in pixels. The effective height is rounded from
     * `rowHeight * scale`.
     * @default 32
     * @api
     */
    rowHeight?: number;
    /**
     * Base height in pixels for each header row. The effective value is scaled
     * by `scale`; defaults to `rowHeight`.
     * @api
     */
    headerRowHeight?: number;
    /**
     * Theme scale coefficient applied to the base row height (`rowHeight =
     * Math.round(baseRowHeight * scale)`). `1` means 100%. Each grid instance
     * owns its own scale — it does not leak to other grids on the page.
     * @default 1
     * @api
     */
    scale?: number;
    /** Enables automatic text wrapping for all cells. @default false @api */
    wrapText?: boolean;
    /**
     * Fallback row height (px) for rows that have not been measured yet.
     * When set (or when `getRowHeight` is set), the grid switches to
     * variable-height mode: each row may have its own height, while unknown
     * rows use this estimate for scrollbar and range math.
     * Defaults to `rowHeight`.
     * @api
     */
    estimatedRowHeight?: number;
    /**
     * Synchronous per-row height resolver. Must be O(1) — it is consulted
     * during virtualization math. Return `undefined` to fall back to the
     * estimated height for that row. Dynamically measured heights (via
     * `setRowHeight`) always win over this resolver.
     *
     * The result is captured when the offset index is (re)built, so the
     * resolver must be stable for a given row index — changing it requires
     * a `setData` / `setColumns` call (or `resetAllRowHeights`).
     * @api
     */
    getRowHeight?: (rowIndex: number, row: T) => number | undefined;
    /** Rows to render beyond the visible viewport (top + bottom buffer). @default 5 */
    rowOverscan?: number;
    /** Columns to render beyond the visible viewport (left + right buffer). @default 2 */
    columnOverscan?: number;
    suppressRowHoverHighlight?: boolean;
    /**
     * Hides the vertical and horizontal column borders drawn on body (row)
     * cells. Header borders are left untouched, so column separators remain
     * visible in the header row while the body appears borderless.
     * @default false
     * @api
     */
    suppressColumnBorders?: boolean;
    /**
     * Enables automatic cell flashing when data is mutated via
     * `grid.applyTransaction()`. Cells whose values changed are highlighted
     * with a CSS transition that fades out automatically, except in columns
     * whose `cellFlash` option is `false`. Pass `true` for the default duration
     * (1000ms), or a number for a custom duration in milliseconds.
     * `false` / `0` / `undefined` disables the feature.
     * @default false
     * @api
     */
    cellFlash?: boolean | number;
    rowStyle?: RowStyle;
    getRowStyle?: (params: RowRenderParams<T>) => RowStyle | undefined;
    rowClass?: string | ((params: RowRenderParams<T>) => string | undefined);
    getRowClass?: (params: RowRenderParams<T>) => string | undefined;
    rowClassRules?: RowClassRules<T>;
    plugins?: GridPlugin<T>[];
    /** Initial filter model applied to the data pipeline. */
    filterModel?: FilterModel;
    /**
     * Initial global quick filter query string. Applied across every column
     * whose `searchable` property is not `false`.
     */
    quickFilter?: string;
    /**
     * Animates visible rows when filtering, sorting, or other data changes
     * reposition them. Row movement uses a separate transform component and
     * does not change the grid's scroll position.
     * @default false
     * @api
     */
    animateRows?: boolean;
    /**
     * License key for Pro plugins. When provided, Pro plugins verify the
     * cryptographic signature and activate full functionality. When missing
     * or invalid, Pro plugins enter demo mode with a non-intrusive watermark.
     * @api
     */
    licenseKey?: string;
    /** Whether data is currently being fetched. Triggers a loading overlay. @default false when data is supplied */
    loading?: boolean;
    /**
     * Custom overlay renderers keyed by overlay type or renderer identifier.
     * A one-argument function receives `OverlayComponentProps`; the legacy
     * two-argument form receives `(payload, state)`.
     */
    overlayComponents?: Record<string, unknown>;
    /**
     * Called with the grid API instance when the grid is ready.
     * Use this to programmatically control overlays, sorting, scrolling, etc.
     * @api
     */
    onGridReady?: (grid: GridApi<T>) => void;
}

export interface ViewportState {
    width: number;
    height: number;
    scrollTop: number;
    scrollLeft: number;
}

/** Ephemeral scroll position — not stored in the Store (no React re-render on scroll). */
export interface ScrollPosition {
    scrollTop: number;
    scrollLeft: number;
}

export interface Range {
    start: number;
    end: number;
}

export interface VirtualItem {
    index: number;
    offset: number;
    size: number;
}

/**
 * A column group projected onto the flat VISIBLE leaf layout.
 *
 * `startIndex` / `endIndex` address the flat ordering of the visible leaf
 * columns — the same indices reported by the `index` field on `ViewportData`
 * columns. `[startIndex, endIndex)` is the span of leaf columns the group
 * header covers on its header row. `depth` is the nesting level
 * (0 = top header row), and groups are listed in pre-order, so the adapter
 * can reconstruct the group tree when rendering stacked header rows.
 */
export interface ColumnGroupViewport<T> {
    group: ColumnGroupDef<T>;
    startIndex: number;
    endIndex: number;
    depth: number;
}

export interface ViewportData<T> {
    rows: Array<{
        id: RowId;
        /** Raw row data for leaf rows; `undefined` for group rows. */
        data: T | undefined;
        /** Zero-based index of the row in the flattened output. */
        index: number;
        /** Nesting depth (0 = outermost group, equal to groupBy length for leaves). */
        level: number;
        /** `'group'` for a group row, `'leaf'` for a data row. */
        type: "group" | "leaf";
        /** The group node when `type === 'group'`, otherwise `undefined`. */
        group: GroupRowNode<T> | undefined;
        /** Absolute vertical offset (px) of the row top. */
        offset: number;
        /** Row height in pixels. */
        height?: number;
    }>;
    /** Fixed total rows rendered above the bottom edge of the viewport. */
    pinnedBottomRows: PinnedBottomRow<T>[];
    /** Scrollable (virtualized) leaf columns of the current horizontal window. */
    columns: Array<{ column: ColumnLeafDef<T>; index: number; offset: number; width: number }>;
    /** Left-pinned leaf columns — always visible, absolute offsets from 0. */
    pinnedLeftColumns: Array<{ column: ColumnLeafDef<T>; index: number; offset: number; width: number }>;
    /** Right-pinned leaf columns — always visible, absolute offsets anchored to totalWidth. */
    pinnedRightColumns: Array<{ column: ColumnLeafDef<T>; index: number; offset: number; width: number }>;
    /**
     * Full ordered leaf columns of each pin group (scrollable or pinned),
     * independent of the current virtual window. Adapters use these together
     * with `getRowSpans` (or `Grid.getRowSpans`) to resolve per-row spanning:
     * the windowed `columns` / `pinned*Columns` above only carry the visible
     * slice, while a span origin may sit before the window and cover into it.
     */
    leafColumns: ColumnLeafDef<T>[];
    /** Full ordered leaf columns of the left-pinned group. See `leafColumns`. */
    pinnedLeftLeafColumns: ColumnLeafDef<T>[];
    /** Full ordered leaf columns of the right-pinned group. See `leafColumns`. */
    pinnedRightLeafColumns: ColumnLeafDef<T>[];
    /**
     * Pre-computed absolute geometry (`offset`/`size`) for every entry of
     * `leafColumns`, aligned by position. Backs span width aggregation.
     */
    columnOffsets: VirtualItem[];
    /** Pre-computed absolute geometry for `pinnedLeftLeafColumns`, aligned by position. */
    pinnedLeftOffsets: VirtualItem[];
    /** Pre-computed absolute geometry for `pinnedRightLeafColumns`, aligned by position. */
    pinnedRightOffsets: VirtualItem[];
    /**
     * Column groups (definitions with leaf spans) — the data needed to render
     * stacked group header rows. Empty when no groups are defined.
     */
    columnGroups: ColumnGroupViewport<T>[];
    /**
     * Number of group header rows stacked above the leaf header row.
     * Equals `maxGroupDepth + 1` when groups exist, `0` otherwise.
     * The total header height is `(headerRowCount + 1) * rowHeight`.
     */
    headerRowCount: number;
    /**
     * Maps each leaf column's flat visible index (the `index` field on
     * `columns` / `pinnedLeftColumns` / `pinnedRightColumns`) to the deepest
     * group depth that covers it.
     *
     * Adapters use this to determine how many gap rows lie between the deepest
     * covering group and the leaf row — leaf headers for columns with a shallow
     * covering group need to extend upward to fill that gap.
     */
    columnGroupDepth: Map<number, number>;
    rowRange: Range;
    /**
     * Rows that intersect the viewport — `rowRange` without the overscan
     * buffer.
     *
     * Adapters must bind these rows eagerly: pooled nodes are recycled in a
     * ring, so a node that was not re-bound shows the data of an unrelated
     * row.
     * @api
     */
    visibleRowRange: Range;
    columnRange: Range;
    /**
     * Per-row vertical offsets aligned with `rowRange` in variable-height mode.
     * Omitted in fixed-height mode.
     * @api
     */
    rowOffsets?: number[];
    /**
     * Per-row heights aligned with `rowRange` in variable-height mode.
     * Omitted in fixed-height mode.
     * @api
     */
    rowHeights?: number[];
    totalWidth: number;
    totalHeight: number;
}

/**
 * Fundamental state owned directly by the Grid Core engine.
 * Contains only rendering, geometry, viewport, and core overlay state.
 *
 * @api
 */
export interface CoreGridState<T> {
    data: T[];
    columns: ColumnDef<T>[];
    viewport: ViewportState;
    rowHeight: number;
    /** Effective height in pixels for each header row, after applying `scale`. */
    headerRowHeight: number;
    /** Theme scale coefficient (1 = 100%). Drives rowHeight geometry. */
    scale: number;
    rowOverscan: number;
    columnOverscan: number;
    /** Cells currently flashed, keyed by `${rowId}:${columnId}` → expiry timestamp. */
    flashedCells: Map<string, number>;
    /** Active overlay state — updated automatically by the grid's overlay manager. */
    overlay: OverlayState;
    /** The cell currently holding grid focus, or `null` before a cell is activated. @api */
    activeCell: ActiveCell | null;
    /** Active cell edit session, or `null` when no cell is being edited. @api */
    editingCell: EditingCell | null;
}

/**
 * Open interface for plugin-contributed state slices.
 * Plugins augment this interface via TypeScript module augmentation.
 *
 * @api
 */
export interface PluginStateExtensions<T> {
    /** Fields the rows are currently grouped by (empty = no grouping). */
    groupBy?: string[];
    /** Expanded state of groups, keyed by group id. */
    expandedGroups?: Record<string, boolean>;
    /** Group column render mode: `'single'` (one Group column) or `'perLevel'` (one column per group level). */
    groupColumnMode?: "single" | "perLevel";
    /** Header text for the Group column in `'single'` mode. */
    groupColumnHeader?: string;
    /** Whether group rows display the number of child rows. */
    showChildCount?: boolean;
    /** Custom renderer for group rows. */
    groupRowRenderer?: GroupRowRenderer<T>;
    /**
     * Global quick filter query string. Applied across every column whose
     * `searchable` property is not `false`. Empty string means no quick filter.
     */
    quickFilter?: string;
}

/**
 * Unified grid state combining core state and modular plugin slices.
 *
 * @api
 */
export interface GridState<T> extends CoreGridState<T>, PluginStateExtensions<T> {
    /** Fields the rows are currently grouped by (empty = no grouping). */
    groupBy: string[];
    /** Expanded state of groups, keyed by group id. */
    expandedGroups: Record<string, boolean>;
    /** Group column render mode: `'single'` (one Group column) or `'perLevel'` (one column per group level). */
    groupColumnMode: "single" | "perLevel";
    /** Header text for the Group column in `'single'` mode. */
    groupColumnHeader: string;
    /** Whether group rows display the number of child rows. */
    showChildCount: boolean;
    /** Custom renderer for group rows. */
    groupRowRenderer?: GroupRowRenderer<T>;
    /** Global quick filter query string. */
    quickFilter: string;
}

export interface GridEvents<T> {
    stateChange: GridState<T>;
    viewportChange: ViewportState;
    scrollTo: ScrollPosition;
    dataChange: T[];
    headerClick: { columnId: string; multiSort: boolean };
    /** Fired when a movable column header starts being dragged. @api */
    columnDragStart: { columnId: string };
    /** Fired when a movable column header drag ends. @api */
    columnDragEnd: { columnId: string };
    /** Fired when a movable column is dropped relative to another leaf header. @api */
    columnDrop: {
        sourceColumnId: string;
        targetColumnId: string;
        position: ColumnDropPosition;
    };
    sortingChanged: Array<{ columnId: string; direction: SortDirection }>;
    rowClick: RowClickEvent<T>;
    rowHover: RowHoverEvent<T>;
    slotsChange: { slot: SlotName; mounts: SlotMount<T>[] };
    /** Fired when a plugin contributes or removes actions for a UI surface. @api */
    actionsChange: { surface: GridActionSurface; actions: GridAction<T>[] };
    overlayChange: OverlayState;
    /** Fired after the filter model changed; the payload is a copy of the new model. */
    filterChanged: FilterModel;
    /** Fired after the global quick filter changed; the payload is the new query string. */
    quickFilterChanged: string;
    /** Fired when adapters should refresh rendered cells without rebinding rows. */
    cellsRefresh: { columnIds?: readonly string[] };
    /** Fired when a popup is opened, updated (`descriptor`) or closed (`null`). */
    popupChange: UIPopupDescriptor | null;
    /** Fired when the user asks for a column's filter menu (e.g. clicks the header filter icon). */
    filterMenuRequest: { columnId: string; anchor: UIPopupAnchor };
    /** Fired when a cell enters edit mode. @api */
    cellEditStart: EditingCell;
    /** Fired when a cell edit is committed; the host remains responsible for updating row data. @api */
    cellEditCommit: EditCommitContext<T>;
    /** Fired when an active cell edit is cancelled. @api */
    cellEditCancel: EditingCell;
}

/** Options for updating plugin-contributed grid state. @api */
export interface GridStateUpdateOptions {
    /** Whether the update invalidates data caches and the structural revision. @default true */
    structural?: boolean;
}

/* ------------------------------------------------------------------ */
/* DOM Pool — reusable row nodes (core manages the "pool slot → row   */
/* index" mapping; DOM is touched only by the adapter via the          */
/* injected bindings contract).                                        */
/* ------------------------------------------------------------------ */

/** Opaque token for a row node owned by the adapter. */
export type RowHost<T> = object;

/** Data snapshot for binding a row node in the pool. */
export interface PooledRow<T> {
    index: number;
    rowId: RowId;
    data: T;
    /** Row kind; omitted only by legacy custom DOM-pool bindings. */
    type?: "group" | "leaf";
    /** Group metadata for synthetic group rows. */
    group?: GroupRowNode<T>;
    offsetY: number;
    height: number;
    /** Pixel width of the row (sum of all column widths) — used to size the row node. */
    width: number;
}

/**
 * Injected node operations. The adapter implements these (e.g. setting
 * `textContent` and `transform: translateY`), while the core decides
 * WHEN and WHICH node to update.
 */
export interface DomPoolBindings<T> {
    createRow(): RowHost<T>;
    bindRow(host: RowHost<T>, row: PooledRow<T>): void;
    transformRow(host: RowHost<T>, offsetY: number): void;
    recycleRow(host: RowHost<T>): void;
    /**
     * Applies a new height to an already bound row node.
     *
     * Called when only the row HEIGHT changed (variable-height mode) while
     * the row itself stayed the same: the content is still valid, so the
     * node only needs a new box. Rebinding instead would re-render every
     * cell of the row and re-trigger its measurement.
     *
     * Optional: when it is not implemented the pool falls back to a full
     * re-bind for height changes.
     * @api
     */
    resizeRow?(host: RowHost<T>, height: number): void;
    /**
     * Updates the row index a node stands for.
     *
     * Called when the node was re-used for a different row but its content
     * could not be re-bound in the same frame (fast scroll, rebind quota).
     * The node keeps the PREVIOUS content until it is bound, but its row
     * index must already describe the NEW row — adapters look rows up by
     * index (e.g. the hover highlight), and a stale index would highlight
     * the wrong node.
     *
     * Optional: when it is not implemented the node keeps its old index
     * until the content is bound.
     * @api
     */
    updateRowIndex?(host: RowHost<T>, rowIndex: number): void;
}

/**
 * Options passed to `DomPool.update()` to control binding behavior.
 *
 * @api
 */
export interface DomPoolUpdateOptions<T> {
    /** Full (post-processing) array of rows. */
    data: T[];
    /** Inclusive start, exclusive end of visible rows (from Virtualizer). */
    rowRange: Range;
    /** Pixel height of each row. */
    rowHeight: number;
    /**
     * Per-row geometry for variable-height mode, aligned with `rowRange`:
     * `rowOffsets[i]` / `rowHeights[i]` describe `data[rowRange.start + i]`.
     * When present, the pool positions each row at its own offset and height
     * instead of `rowIndex * rowHeight`. Omitted in fixed-height mode.
     * @api
     */
    rowOffsets?: number[];
    /** Per-row heights aligned with `rowOffsets`. See `rowOffsets`. @api */
    rowHeights?: number[];
    /**
     * Rows that intersect the viewport (a subset of `rowRange`, without the
     * overscan buffer).
     *
     * These rows are bound even when `skipBind` is set: a recycled node that
     * is not re-bound keeps the content of a completely unrelated row, and
     * the user would see the wrong data in the visible area. The off-screen
     * rows follow the rebind quota.
     * @api
     */
    visibleRowRange?: Range;
    /** Pixel width of each row (sum of all column widths). */
    rowWidth: number;
    /**
     * When `true`, row position (transform) is updated but content binding
     * (`bindRow`) is skipped — the row displays previous content at the
     * correct new position. Used during fast scroll to avoid synchronous
     * React commits that exceed the 16ms frame budget.
     *
     * @default false
     */
    skipBind?: boolean;
}

/** Result of a viewport frame update (informational for tests/debugging). */
export interface DomPoolUpdate<T> {
    windowStart: number;
    windowEnd: number;
    poolSize: number;
    bound: Array<{ host: RowHost<T>; row: PooledRow<T> }>;
    positioned: Array<{ host: RowHost<T>; offsetY: number }>;
    recycled: RowHost<T>[];
}

export type RowClickEvent<T> = RowRenderParams<T> & {
    ctrlKey: boolean;
    shiftKey: boolean;
};

export type RowHoverEvent<T> = RowRenderParams<T> & {
    hovered: boolean;
};

export interface GridPlugin<T> {
    name: string;
    register(api: GridApi<T>): void | (() => void);
    getRowClass?(params: RowRenderParams<T>): string | undefined;
    getRowStyle?(params: RowRenderParams<T>): RowStyle | undefined;
}

/**
 * A single targeted row transaction: add, update, or remove rows by their
 * stable identifier (`getRowId`) without recreating the whole data array.
 *
 * Rows are matched against the current dataset by their row id. `add`
 * appends new rows (optionally at `addIndex`), `update` replaces existing
 * rows matched by id, and `remove` drops rows matched by id or by row object
 * reference. Use a stable `getRowId` (a business key, not the row index) so
 * row identity survives reordering and transactions.
 *
 * @api
 */
export interface RowTransaction<T> {
    /** Rows to add. Each row receives a stable id via `getRowId`. */
    add?: T[];
    /**
     * Zero-based index at which added rows are inserted.
     * Defaults to appending at the end of the dataset.
     * @default dataset length
     * @api
     */
    addIndex?: number;
    /** Rows to update. Each row is matched by id and replaced with the new data. */
    update?: T[];
    /**
     * Rows to remove, given either as row objects (matched by id/reference)
     * or as raw row ids.
     * @api
     */
    remove?: Array<T | RowId>;
}

/**
 * Outcome of `Grid.applyTransaction`: the added, updated and removed rows
 * with their resolved ids and indexes in the dataset.
 *
 * @api
 */
export interface TransactionResult<T> {
    /** Rows that were added, with their resolved id and index. */
    added: RowNode<T>[];
    /** Rows that were updated, with their resolved id and index. */
    updated: RowNode<T>[];
    /** Rows that were removed, with their resolved id and previous index. */
    removed: RowNode<T>[];
}

/* ------------------------------------------------------------------ */
/* Slot Architecture — blocks where plugins mount their widgets       */
/* ------------------------------------------------------------------ */

export type SlotName = "top" | "bottom" | "left" | "right" | "bodyTop" | "bodyBottom" | "down";
export type SlotPosition = "start" | "center" | "end";

/**
 * Placement of a single UI block that a plugin mounts into a slot.
 *
 * Generic over `Name` so every plugin can restrict the accepted block names,
 * e.g. `BlockConfig<"rowInfo" | "pageSize" | "navigation">` in the pagination
 * plugin, while still being able to target any slot / position.
 */
export interface BlockConfig<Name extends string = string> {
    name: Name;
    slot?: SlotName;
    position?: SlotPosition;
    priority?: number;
}

export type SlotNodeEventName =
    "click" | "change" | "keydown" | "pointerdown" | "pointermove" | "pointerup" | "dblclick";

export interface SlotNodeEvent {
    value?: string;
    key?: string;
    clientX?: number;
    clientY?: number;
    button?: number;
}

/**
 * Context passed to the slot content provider. Headless: the plugin
 * works only with the core API and state — no DOM or framework code.
 */
export interface SlotRenderContext<T> {
    api: GridApi<T>;
    state: GridState<T>;
    slot?: SlotName;
}

/** Raw HTML fragment (adapter inserts via innerHTML). */
export interface SlotHtmlContent {
    type: "html";
    html: string;
}

/**
 * Declarative DOM node for a slot: the adapter materializes it into a real
 * element and binds handlers. This lets a headless plugin (e.g. pagination)
 * create buttons without depending on React / Vue / Svelte.
 */
export interface SlotNodeContent<T> {
    type: "node";
    tag: string;
    attrs?: Record<string, string | number | boolean | undefined>;
    on?: Partial<Record<SlotNodeEventName, (context: SlotRenderContext<T>, event: SlotNodeEvent) => void>>;
    children?: SlotContent[];
}

/**
 * Request for a native adapter component: the adapter keeps a registry
 * `kind → renderer` and mounts a full component (e.g. a React component)
 * directly into the slot.
 */
export interface SlotComponentContent {
    type: "component";
    kind: string;
    payload?: unknown;
}

/**
 * Headless description of slot content. The value is opaque (just like the
 * result of `cellRenderer`): the core stores and propagates it as `unknown`,
 * and the adapter materializes it according to a documented runtime protocol:
 *
 *   - `string | number`                  → plain text;
 *   - `SlotHtmlContent`                  → HTML fragment;
 *   - `SlotNodeContent`                  → declarative DOM node;
 *   - `SlotComponentContent`             → component from the adapter registry;
 *   - any other object                    → framework-native value
 *     (in the React adapter this is a `ReactNode`, including React components).
 */
export type SlotContent = unknown;

/** Static content or a function that computes it on each render. */
export type SlotProvider<T> = SlotContent | ((context: SlotRenderContext<T>) => SlotContent);

export interface SlotMountOptions {
    /** Stable identifier (needed for unmount and key-preserving re-render). */
    id?: string;
    /** Order within the slot: lower comes first (default 0). */
    priority?: number;
    /** Alignment group within the slot (default "start"). */
    position?: SlotPosition;
}

export interface SlotMount<T> {
    id: string;
    slot: SlotName;
    content: SlotProvider<T>;
    priority: number;
    position: SlotPosition;
    unmount(): void;
}

/**
 * Open interface for plugin-contributed API methods.
 * Plugins augment this interface via TypeScript module augmentation.
 *
 * @api
 */
export interface PluginApiExtensions<T> {
    /** Registers column id -> aggregation function mappings. */
    registerAggregationFuncs: (funcs: Record<string, ResolvedAggregationFunc<T>>) => () => void;
}

/**
 * Base grid API surface provided by the core engine.
 *
 * @api
 */
export interface CoreGridApi<T> {
    getState(): GridState<T>;
    /**
     * Updates the grid state via partial patch or reducer.
     * @param updater - State slice patch or updater function.
     * @param options - Set `structural` to `false` for presentation-only plugin state.
     * @api
     */
    setState(updater: StateUpdater<GridState<T>>, options?: GridStateUpdateOptions): void;
    /**
     * Registers methods dynamically contributed by plugins.
     * These methods are attached both to `api.methods` and directly to `api`.
     * @param methods - Methods to register.
     * @returns Cleanup callback to unregister the methods.
     * @api
     */
    registerMethods(methods: Record<string, unknown>): () => void;
    /** Extensible multi-stage data transformation pipeline. */
    readonly pipeline: DataPipeline<T>;
    /** Namespace for plugin-contributed methods. */
    readonly methods: Record<string, unknown>;
    getScrollPosition(): ScrollPosition;
    /**
     * Requests a native scroll position update from the active adapter.
     * @param position - Scroll coordinates to update.
     * @api
     */
    scrollTo(position: Partial<ScrollPosition>): void;
    getViewportData(): ViewportData<T>;
    getColumnWidth(columnId: string): number | undefined;
    getProcessedData(options?: PipelineRunOptions): T[];
    /**
     * Returns the active dataset consumed by the virtualizer and DOM pool.
     * When grouping or a custom row model is active, returns the transformed rows;
     * otherwise returns the processed data rows.
     * @api
     */
    getRows(): unknown[];
    /**
     * Returns the rows after core filtering but before plugin processors.
     * @api
     */
    getFilteredData(): T[];
    /** Returns the registered generic row hierarchy capability, if any. @api */
    getRowHierarchy(): RowHierarchy<T> | undefined;
    /**
     * Registers a generic row hierarchy capability.
     * Only one active hierarchy provider is supported per grid instance.
     * @param hierarchy - The active row hierarchy implementation.
     * @returns Cleanup callback to unregister the provider.
     * @api
     */
    registerRowHierarchy(hierarchy: RowHierarchy<T>): () => void;
    /** Returns the active row-selection capability, if a selection plugin is registered. @api */
    getRowSelection(): RowSelection | undefined;
    /**
     * Registers the row-selection capability for other plugins to consume.
     * @param selection - The active row-selection implementation.
     * @returns Cleanup callback to unregister the provider.
     * @api
     */
    registerRowSelection(selection: RowSelection): () => void;
    getRowId(row: T, index: number): RowId;
    /**
     * Resolves the normalized horizontal span of a single body cell.
     * Clips the declared `colSpan` to the pin group and falls back to `1`
     * for invalid declarations or resolver errors.
     * @param data - Raw row data object.
     * @param index - Zero-based row index in the processed dataset.
     * @param column - Column definition being evaluated.
     * @param columnIndex - Position of the column in the visible leaf layout.
     * @param columnCount - Total number of visible leaves in the pin group.
     * @returns Normalized span width in columns (`1` = no merge).
     * @api
     */
    resolveColSpan(data: T, index: number, column: ColumnLeafDef<T>, columnIndex: number, columnCount: number): number;
    /**
     * Resolves the per-row span layout for one pin group of the body.
     * Computes merged widths and covered cells across the FULL leaf group.
     * @param data - Raw row data object.
     * @param index - Zero-based row index in the processed dataset.
     * @param columns - Full ordered leaves of one pin group.
     * @param offsets - Pre-computed absolute geometry for `columns`.
     * @returns Per-row span layout for the group.
     * @api
     */
    getRowSpans(
        data: T,
        index: number,
        columns: ColumnLeafDef<T>[],
        offsets: { offset: number; size: number }[],
    ): RowSpanLayout;
    setData(data: T[] | null | undefined): void;
    /**
     * Chunk-append API for incremental data loading (infinite scroll, live
     * feeds): appends `rows` to the end of the existing dataset without
     * rebuilding it from the host side. Patches the State Store directly and
     * emits a single `dataChange` with the combined array. Empty or missing
     * `rows` is a no-op.
     * @param rows - Chunk of rows appended to the end of the dataset.
     * @api
     */
    appendData(rows: T[] | null | undefined): void;
    /**
     * Applies a targeted row transaction (add / update / remove) to the State
     * Store without recreating the whole data array.
     *
     * Rows are matched by their stable id (`getRowId`). The pipeline caches
     * (filtered / processed data) are invalidated and the virtualizer's
     * row-height cache is reset only for the affected rows (or fully when the
     * dataset size changes), avoiding heavy recomputation.
     *
     * Emits a single `dataChange` with the resulting dataset and bumps the
     * grid revision.
     * @param transaction - The rows to add, update and/or remove.
     * @returns The added, updated and removed rows with resolved ids/indexes.
     * @api
     */
    applyTransaction(transaction: RowTransaction<T>): TransactionResult<T>;
    /**
     * Checks whether a data-backed cell can be edited by its column or grid rule.
     * @param rowId - Stable row identifier.
     * @param columnId - Column identifier.
     * @param rowIndex - Known processed row index, used by adapters to avoid scanning the dataset.
     * @api
     */
    isCellEditable(rowId: RowId, columnId: string, rowIndex?: number): boolean;
    /** Sets the active cell without entering edit mode. @api */
    setActiveCell(activeCell: ActiveCell | null): void;
    /** Replaces the grid-level fallback editability rule. @api */
    setEditable(editable?: EditablePredicate<T>): void;
    /**
     * Starts editing a data-backed cell, if it is editable.
     * @param rowId - Stable row identifier.
     * @param columnId - Column identifier.
     * @param rowIndex - Known processed row index, used by adapters to avoid scanning the dataset.
     * @returns Whether an edit session was started.
     * @api
     */
    startEdit(rowId: RowId, columnId: string, rowIndex?: number): boolean;
    /** Updates the current cell's uncommitted value. @api */
    updateDraft(value: unknown): void;
    /**
     * Parses and validates the current draft, then emits `cellEditCommit`.
     * The grid does not mutate the row dataset.
     * @returns Whether the draft was committed.
     * @api
     */
    commitEdit(): boolean;
    /** Cancels the active edit session and emits `cellEditCancel`. @api */
    cancelEdit(): void;
    /**
     * Records the measured DOM height of a row (variable-height mode).
     * Heights below 1px delta are ignored to prevent feedback loops between
     * measurement and layout. Switching the height of rows above the current
     * scroll position keeps the anchored row visually stable: the returned
     * value is the scrollTop correction (px, may be negative) the adapter
     * must apply to its scroll container to prevent viewport jumps.
     * @param rowIndex - Zero-based index in the processed dataset.
     * @param height - Measured row height in pixels (must be finite and > 0).
     * @param options - Optional anchoring control.
     * @returns ScrollTop adjustment in pixels (`0` = no anchoring needed).
     * @api
     */
    setRowHeight(rowIndex: number, height: number, options?: RowHeightUpdateOptions): number;
    /**
     * Updates structural grid metrics at runtime (e.g. the base row height when
     * a theme scales the grid). Recomputes the virtualizer geometry and notifies
     * Store subscribers so the host re-renders with the new layout.
     * @param metrics - Metrics to apply; omitted fields are left unchanged.
     * @api
     */
    setMetrics(metrics: GridMetrics): void;
    /**
     * Removes a measured row height (e.g. when row content collapses back to
     * the estimate). Returns the scrollTop correction like `setRowHeight`.
     * @param rowIndex - Zero-based index in the processed dataset.
     * @param options - Optional anchoring control.
     * @returns ScrollTop adjustment in pixels (`0` = no anchoring needed).
     * @api
     */
    resetRowHeight(rowIndex: number, options?: RowHeightUpdateOptions): number;
    /** Removes all measured row heights (e.g. after `setColumns`). @api */
    resetAllRowHeights(): void;
    /**
     * Returns the absolute vertical offset (px) of the top of a row,
     * accounting for variable heights. Falls back to `index * rowHeight`
     * when no measurements exist.
     * @param rowIndex - Zero-based index in the processed dataset.
     * @api
     */
    getRowTop(rowIndex: number): number;
    /**
     * Returns the current (measured, resolved, or estimated) height of a row.
     * @param rowIndex - Zero-based index in the processed dataset.
     * @api
     */
    getRowHeight(rowIndex: number): number;
    setViewport(viewport: Partial<ViewportState>): void;
    refresh(): void;
    /**
     * Refreshes rendered cell contents and row presentation without rebinding rows.
     * @param columnIds - Optional column IDs to refresh; omitted to refresh all visible cells.
     * @api
     */
    refreshCells(columnIds?: readonly string[]): void;
    subscribe(listener: () => void): () => void;
    on<EventName extends keyof GridEvents<T>>(
        event: EventName,
        listener: (payload: GridEvents<T>[EventName]) => void,
    ): () => void;
    onAny(listener: (event: string, payload: unknown) => void): () => void;
    /** Emits a typed grid event for plugin-to-plugin and adapter notifications. */
    emit<EventName extends keyof GridEvents<T>>(event: EventName, payload: GridEvents<T>[EventName]): void;
    registerPlugin(plugin: GridPlugin<T>): () => void;
    /**
     * Registers an element that an adapter renders in each leaf column header.
     * @param extension - Headless header contribution.
     * @returns Cleanup callback that unregisters this contribution.
     * @api
     */
    registerHeaderExtension(extension: ColumnHeaderExtension<T>): () => void;
    /**
     * Returns registered header contributions in render order.
     * @param position - Optional header region to filter by.
     * @api
     */
    getHeaderExtensions(position?: ColumnHeaderExtensionPosition): ColumnHeaderExtension<T>[];
    registerDataProcessor(processor: DataProcessor<T>): () => void;
    /**
     * Registers a grouped-row model decorator. Decorators run only when the
     * underlying grouped row array changes, not on scroll-only viewport updates.
     * @api
     */
    registerGroupedRowProcessor(processor: GroupedRowProcessor<T>): () => void;
    /**
     * Registers a provider for rows pinned to the bottom of the viewport.
     * Providers must use cached model data for scroll-time resolution.
     * @api
     */
    registerPinnedBottomRowProvider(provider: PinnedBottomRowProvider<T>): () => void;
    /**
     * Replaces the column definitions. Pass a second argument to update the shared leaf-column defaults.
     * @param columns - New column definitions.
     * @param defaultColumnDef - Updated defaults; pass `undefined` to clear existing defaults.
     * @api
     */
    setColumns(columns: ColumnDef<T>[], defaultColumnDef?: DefaultColumnDef<T>): void;
    headerClick(columnId: string, multiSort?: boolean): void;
    rowClick(row: RowClickEvent<T>): void;
    rowHover(row: RowHoverEvent<T>): void;
    readonly slots: SlotManager<T>;
    /** Registry of UI-independent plugin actions. */
    readonly actions: GridActionRegistry<T>;
    readonly icons: IconRegistry<T>;
    getSlotMounts(slot: SlotName): SlotMount<T>[];
    /**
     * Returns the `licenseKey` supplied in `GridOptions`. The core never
     * interprets the key; Pro plugins verify it themselves.
     * @api
     */
    getLicenseKey(): string | undefined;
    /**
     * Shows an overlay using the supplied options.
     *
     * Manual overlays take precedence over automatic states until `hideOverlay`
     * is called. Vertical scrolling is locked for every active overlay;
     * `blockScroll` controls whether horizontal scrolling is locked.
     * @param options - Overlay type, scope, message, and custom render payload.
     * @api
     */
    showOverlay(options: OverlayOptions): void;
    /**
     * Hides the current overlay and re-enables automatic overlay evaluation
     * based on the Data Pipeline state.
     * @api
     */
    hideOverlay(): void;
    /**
     * Returns the current overlay state (a copy).
     * @api
     */
    getOverlayState(): OverlayState;
    /**
     * Marks the grid as loading or not — triggers automatic overlay
     * re-evaluation. When loading completes with an error, pass it as the
     * second argument to show the automatic error overlay. A subsequent
     * successful `setData` clears the error.
     * @api
     */
    setLoading(isLoading: boolean, error?: unknown): void;
    /**
     * Replaces the whole filter model. Filtering runs before every data
     * processor (sorting, pagination, ...) and its result is cached until the
     * data, columns or filter model change. Emits `filterChanged`.
     * @param model - New filter model; an empty object clears all filters.
     * @api
     */
    setFilterModel(model: FilterModel): void;
    /**
     * Returns a copy of the current filter model.
     * @api
     */
    getFilterModel(): FilterModel;
    /**
     * Sets (replaces) the single condition of one column, or removes that
     * column's filter when `condition` is `null`.
     * @param field - Column id or field.
     * @param condition - New condition, or `null` to clear.
     * @api
     */
    setColumnFilter(field: string, condition: FilterCondition | null): void;
    /**
     * Removes every column filter.
     * @api
     */
    clearFilters(): void;
    /**
     * Sets the global quick filter query string. The query is split on commas
     * and matched case-insensitively against every column whose `searchable`
     * property is not `false`, using the column's `valueGetter` when present.
     * An empty string clears the quick filter. Emits `quickFilterChanged`.
     * @param query - The quick filter query.
     * @api
     */
    setQuickFilter(query: string): void;
    /**
     * Returns the current global quick filter query string.
     * @api
     */
    getQuickFilter(): string;
    /**
     * Declares that a plugin provides a column filter menu. While at least one
     * provider is registered, adapters show the filter icon in column headers.
     * @returns Function that removes the registration.
     * @api
     */
    registerFilterMenu(): () => void;
    /**
     * Whether a filter menu provider is registered.
     * @api
     */
    hasFilterMenu(): boolean;
    /**
     * Asks the filter menu provider to open the menu of a column (emits `filterMenuRequest`).
     * @param columnId - Column id.
     * @param anchor - Viewport-relative rectangle of the trigger element.
     * @api
     */
    requestFilterMenu(columnId: string, anchor: UIPopupAnchor): void;
    /**
     * Opens (or updates, when the id matches) a declarative popup rendered by
     * the active UI adapter.
     * @param descriptor - Framework-agnostic popup description.
     * @api
     */
    openPopup(descriptor: UIPopupDescriptor): void;
    /**
     * Closes the active popup, if any.
     * @api
     */
    closePopup(): void;
    /**
     * Returns the active popup descriptor or `null`.
     * @api
     */
    getPopup(): UIPopupDescriptor | null;
    /** Monotonic counter for structural changes (refresh / data / columns). */
    getRevision(): number;
    destroy(): void;
    isDestroyed(): boolean;
}

/**
 * Complete grid API surface combining core methods and modular plugin extensions.
 *
 * @api
 */
export interface GridApi<T> extends CoreGridApi<T>, PluginApiExtensions<T> {}
