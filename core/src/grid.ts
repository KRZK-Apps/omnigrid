import {
    applyDefaultColumnDef,
    applyWrapText,
    flattenColumns,
    getCellValue,
    getColumnGroups,
    getRowSpans,
    inferColumns,
    isColumnGroup,
    resolveColSpan,
} from "./columns.js";
import { EventBus } from "./events.js";
import { applyFilterModel, applyQuickFilter, isActiveCondition } from "./filtering.js";
import type { ColumnFilterModel, FilterCondition, FilterModel } from "./filtering.js";
import { buildGroupTree, computeAggregations, flattenTree } from "./groupingPipeline.js";
import { IconRegistry } from "./icons.js";
import { evaluateAutoOverlay } from "./overlays.js";
import type { OverlayOptions, OverlayState, OverlayType } from "./overlays.js";
import { GridActionRegistry } from "./actions.js";
import { DataPipeline } from "./pipeline.js";
import type { PipelineRunOptions } from "./pipeline.js";
import { SlotManager } from "./slots.js";
import { type StateUpdater, Store } from "./store.js";
import type {
    ActiveCell,
    AggregationFunc,
    ColumnHeaderExtension,
    ColumnHeaderExtensionPosition,
    ColumnDef,
    ColumnLeafDef,
    DataProcessor,
    DataRowNode,
    DefaultColumnDef,
    EditCommitContext,
    EditablePredicate,
    EditingCell,
    GridApi,
    GridEvents,
    GridMetrics,
    GridOptions,
    GridPlugin,
    GridState,
    GroupRowNode,
    GroupRowRenderer,
    Range,
    RowClickEvent,
    RowHeightUpdateOptions,
    RowHierarchy,
    RowHoverEvent,
    RowId,
    RowNode,
    RowSelection,
    RowSpanLayout,
    RowTransaction,
    ScrollPosition,
    GridStateUpdateOptions,
    GroupedRowProcessor,
    SlotMount,
    SlotName,
    TransactionResult,
    TreeRowNode,
    PinnedBottomRow,
    PinnedBottomRowProvider,
    ViewportData,
    ViewportState,
} from "./types.js";
import { PopupManager } from "./ui.js";
import type { UIPopupAnchor, UIPopupDescriptor } from "./ui.js";
import { Virtualizer } from "./virtualizer.js";

function haveSameColumnProperties(previous: object, next: object, ignoredKeys: string[]): boolean {
    const previousProperties = previous as Record<string, unknown>;
    const nextProperties = next as Record<string, unknown>;
    const previousKeys: string[] = Object.keys(previousProperties).filter((key) => !ignoredKeys.includes(key));
    const nextKeys: string[] = Object.keys(nextProperties).filter((key) => !ignoredKeys.includes(key));
    return (
        previousKeys.length === nextKeys.length &&
        previousKeys.every((key) => nextKeys.includes(key) && previousProperties[key] === nextProperties[key])
    );
}

function areColumnDefinitionsEqualExceptSizing<T>(previous: ColumnDef<T>[], next: ColumnDef<T>[]): boolean {
    if (previous.length !== next.length) return false;

    return previous.every((previousColumn, index) => {
        const nextColumn = next[index];
        if (!nextColumn) return false;

        if (isColumnGroup(previousColumn)) {
            return (
                isColumnGroup(nextColumn) &&
                haveSameColumnProperties(previousColumn, nextColumn, ["children"]) &&
                areColumnDefinitionsEqualExceptSizing(previousColumn.children, nextColumn.children)
            );
        }

        return !isColumnGroup(nextColumn) && haveSameColumnProperties(previousColumn, nextColumn, ["width", "flex"]);
    });
}

function haveColumnSizingChanged<T>(previous: ColumnDef<T>[], next: ColumnDef<T>[]): boolean {
    return previous.some((previousColumn, index) => {
        const nextColumn = next[index];
        if (!nextColumn) return false;
        if (isColumnGroup(previousColumn)) {
            return isColumnGroup(nextColumn) && haveColumnSizingChanged(previousColumn.children, nextColumn.children);
        }
        return (
            !isColumnGroup(nextColumn) &&
            (previousColumn.width !== nextColumn.width || previousColumn.flex !== nextColumn.flex)
        );
    });
}

export class Grid<T> implements GridApi<T> {
    private readonly store: Store<GridState<T>>;
    private readonly events = new EventBus<GridEvents<T>>();
    private readonly virtualizer: Virtualizer<T>;
    private baseRowHeight: number;
    private baseHeaderRowHeight: number | undefined;
    private readonly cleanupPlugins = new Set<() => void>();
    private readonly pluginRegistrations = new Map<GridPlugin<T>, () => void>();
    private readonly headerExtensions = new Map<string, ColumnHeaderExtension<T>>();
    private readonly dataProcessors = new Set<DataProcessor<T>>();
    private readonly groupedRowProcessors = new Set<GroupedRowProcessor<T>>();
    private readonly pinnedBottomRowProviders = new Set<PinnedBottomRowProvider<T>>();
    private decoratedGroupedRowsSource: TreeRowNode<T>[] | null = null;
    private decoratedGroupedRowsCache: TreeRowNode<T>[] | null = null;
    private rowHierarchy?: RowHierarchy<T>;
    private rowSelection?: RowSelection;
    private readonly resolveRowId: NonNullable<GridOptions<T>["getRowId"]>;
    public readonly slots: SlotManager<T>;
    public readonly actions: GridActionRegistry<T>;
    public readonly icons = new IconRegistry<T>();
    public readonly pipeline: DataPipeline<T>;
    public readonly methods: Record<string, unknown> = {};
    private processedDataCache: T[] | null = null;
    private leafColumnReference: ColumnDef<T>[] | null = null;
    private leafColumnsById = new Map<string, ColumnLeafDef<T>>();
    /** Output of the built-in filter stage; sits in front of every data processor. */
    private filteredDataCache: T[] | null = null;
    /** Flattened grouped rows (TreeRowNode[]), invalidated on structural/group changes. */
    private groupedRowsCache: TreeRowNode<T>[] | null = null;
    private groupedRowsRevision = -1;
    /** Column id -> aggregation function map, registered by aggregation plugins. */
    private aggregationFuncs: Map<string, AggregationFunc<T>> = new Map();
    private filterModel: FilterModel = {};
    private filterMenuProviders = 0;
    private readonly popups = new PopupManager((popup) => this.events.emit("popupChange", popup));
    private revision = 0;
    private destroyed = false;
    /** Guards the coalesced `stateChange` microtask so one synchronous tick emits at most one event. */
    private stateChangeScheduled = false;

    /**
     * Overlay management state:
     * - `loading`: whether the grid is fetching data (set via setLoading / options.loading)
     * - `overlayState`: the current active overlay (type + payload)
     * - `overlayManual`: whether the overlay was set manually (showOverlay), which
     *   disables auto-evaluation until hideOverlay re-enables it.
     */
    private readonly licenseKey: string | undefined;
    private defaultColumnDef: DefaultColumnDef<T> | undefined;
    private editableRule: GridOptions<T>["editable"];
    private loading = false;
    private hasData = true;
    private loadError: unknown;
    private overlayState: OverlayState = { type: null };
    private overlayManual = false;
    private autoColumnsPending = false;
    private readonly autoColumnHeaderMode: GridOptions<T>["autoColumnHeaderMode"];
    private readonly getColumnHeader: GridOptions<T>["getColumnHeader"];
    /** Grid-level `wrapText` flag — applied to every column without an explicit one. */
    private wrapTextAll: boolean | undefined;

    /** Normalized cell flash configuration. `false` when disabled. */
    private cellFlash: { enabled: boolean; durationMs: number } | false = false;
    /** Cells currently flashed: key `${rowId}:${columnId}` → expiry timestamp. */
    private flashedCells = new Map<string, number>();

    /**
     * Separate ephemeral scroll position that is NOT stored in the Store.
     *
     * Scroll-only updates (scrollTop/scrollLeft) flow through here and never
     * trigger Store notifications, so React (or any adapter subscribed to the
     * Store) does NOT re-render on every scroll frame. Dimension changes
     * (width / height) still go through the Store and DO trigger re-renders.
     */
    private scrollPosition: ScrollPosition = { scrollTop: 0, scrollLeft: 0 };

    public constructor(options: GridOptions<T>) {
        this.autoColumnsPending = options.columns === undefined && (options.data?.length ?? 0) === 0;
        this.autoColumnHeaderMode = options.autoColumnHeaderMode;
        this.getColumnHeader = options.getColumnHeader;
        const scale: number = options.scale ?? 1;
        this.baseRowHeight = options.rowHeight ?? 32;
        this.baseHeaderRowHeight = options.headerRowHeight;
        const state: GridState<T> = {
            data: options.data ?? [],
            columns: applyWrapText(
                applyDefaultColumnDef(
                    options.columns ??
                        inferColumns(options.data, options.getColumnHeader, options.autoColumnHeaderMode),
                    options.defaultColumnDef,
                ),
                options.wrapText,
            ),
            viewport: { width: 0, height: 0, scrollTop: 0, scrollLeft: 0 },
            rowHeight: Math.round(this.baseRowHeight * scale),
            headerRowHeight: Math.round((this.baseHeaderRowHeight ?? this.baseRowHeight) * scale),
            scale,
            groupBy: [],
            expandedGroups: {},
            groupColumnMode: "single",
            groupColumnHeader: "Group",
            showChildCount: true,
            groupRowRenderer: undefined,
            rowOverscan: options.rowOverscan ?? 5,
            columnOverscan: options.columnOverscan ?? 2,
            flashedCells: new Map(),
            overlay: { type: null },
            activeCell: null,
            editingCell: null,
            quickFilter: options.quickFilter ?? "",
        };
        this.store = new Store(state);
        this.licenseKey = options.licenseKey;
        this.defaultColumnDef = options.defaultColumnDef;
        this.editableRule = options.editable;
        this.resolveRowId = options.getRowId ?? ((_row, index) => index);
        this.loading = options.loading ?? false;
        this.hasData = options.data !== undefined && options.data !== null;
        this.wrapTextAll = options.wrapText;
        const raw = options.cellFlash;
        this.cellFlash =
            raw === true
                ? { enabled: true, durationMs: 1000 }
                : typeof raw === "number" && raw > 0
                  ? { enabled: true, durationMs: raw }
                  : false;
        if (options.filterModel) this.filterModel = Grid.cloneFilterModel(options.filterModel);
        this.virtualizer = new Virtualizer({
            rowHeight: state.rowHeight,
            estimatedRowHeight: options.estimatedRowHeight ?? options.rowHeight,
            getRowHeight: options.getRowHeight
                ? (rowIndex: number): number | undefined => {
                      const data: T[] = this.getProcessedData();
                      const row: T | undefined = data[rowIndex];
                      return row !== undefined ? options.getRowHeight!(rowIndex, row) : undefined;
                  }
                : undefined,
            rowOverscan: state.rowOverscan,
            columnOverscan: state.columnOverscan,
        });
        this.slots = new SlotManager<T>({
            onChange: (slot: SlotName, mounts: SlotMount<T>[]) => {
                this.store.setState({}, { force: true });
                this.events.emit("slotsChange", { slot, mounts });
            },
        });
        this.actions = new GridActionRegistry<T>((surface, actions) => {
            this.store.setState({}, { force: true });
            this.events.emit("actionsChange", { surface, actions });
        });
        this.pipeline = new DataPipeline<T>(() => {
            this.processedDataCache = null;
            this.groupedRowsCache = null;
            this.groupedRowsRevision = -1;
            if (!this.destroyed) this.recomputeOverlay();
        });
        this.store.subscribe(() => this.scheduleStateChange());
        options.plugins?.forEach((plugin) => this.registerPlugin(plugin));
        this.recomputeOverlay();
    }

    /** Returns the calculated width for a visible column, including off-screen columns. */
    public getColumnWidth(columnId: string): number | undefined {
        const state = this.getState();
        const visibleColumns = this.getVisibleLeafColumns();
        if (!visibleColumns.some((column) => column.id === columnId)) return undefined;

        const pinnedLeft = visibleColumns.filter((column) => column.pinned === "left");
        const scrollable = visibleColumns.filter((column) => !column.pinned);
        const pinnedRight = visibleColumns.filter((column) => column.pinned === "right");
        const pinnedLeftOffsets = this.virtualizer.getColumnOffsets(pinnedLeft, state.viewport.width);
        const pinnedRightOffsets = this.virtualizer.getColumnOffsets(pinnedRight, state.viewport.width);
        const pinnedLeftWidth = pinnedLeftOffsets.reduce((sum, item) => sum + item.size, 0);
        const pinnedRightWidth = pinnedRightOffsets.reduce((sum, item) => sum + item.size, 0);
        const scrollableWidth = Math.max(0, state.viewport.width - pinnedLeftWidth - pinnedRightWidth);
        const scrollableOffsets = this.virtualizer.getColumnOffsets(scrollable, scrollableWidth);

        const pinnedLeftIndex = pinnedLeft.findIndex((column) => column.id === columnId);
        if (pinnedLeftIndex >= 0) return pinnedLeftOffsets[pinnedLeftIndex].size;
        const pinnedRightIndex = pinnedRight.findIndex((column) => column.id === columnId);
        if (pinnedRightIndex >= 0) return pinnedRightOffsets[pinnedRightIndex].size;
        const scrollableIndex = scrollable.findIndex((column) => column.id === columnId);
        return scrollableOffsets[scrollableIndex]?.size;
    }

    public getState(): GridState<T> {
        return this.store.getState();
    }

    /** Returns the row hierarchy capability registered by the active row-model plugin. @api */
    public getRowHierarchy(): RowHierarchy<T> | undefined {
        return this.rowHierarchy;
    }

    /**
     * Registers the row hierarchy capability for composite row models.
     * @param hierarchy - The active row hierarchy implementation.
     * @returns Cleanup callback to unregister the provider.
     * @api
     */
    public registerRowHierarchy(hierarchy: RowHierarchy<T>): () => void {
        this.assertActive();
        if (this.rowHierarchy && this.rowHierarchy !== hierarchy) {
            throw new Error("A row hierarchy provider is already registered for this grid");
        }
        this.rowHierarchy = hierarchy;
        return () => {
            if (this.rowHierarchy === hierarchy) this.rowHierarchy = undefined;
        };
    }

    /** Returns the row-selection capability registered by the active selection plugin. @api */
    public getRowSelection(): RowSelection | undefined {
        return this.rowSelection;
    }

    /**
     * Registers the generic row-selection capability for other plugins.
     * @param selection - The active row-selection implementation.
     * @returns Cleanup callback to unregister the provider.
     * @api
     */
    public registerRowSelection(selection: RowSelection): () => void {
        this.assertActive();
        if (this.rowSelection && this.rowSelection !== selection) {
            throw new Error("A row selection provider is already registered for this grid");
        }
        this.rowSelection = selection;
        return () => {
            if (this.rowSelection === selection) this.rowSelection = undefined;
        };
    }

    /**
     * Updates the grid state via partial patch or functional updater.
     * Accessible by plugins to update their contributed state slices.
     * @param updater - Partial state patch or reducer function.
     * @param options - Set `structural` to `false` for presentation-only plugin state.
     * @api
     */
    public setState(updater: StateUpdater<GridState<T>>, options: GridStateUpdateOptions = {}): void {
        this.assertActive();
        if (options.structural !== false) {
            this.filteredDataCache = null;
            this.processedDataCache = null;
            this.groupedRowsCache = null;
            this.groupedRowsRevision = -1;
            this.revision += 1;
        }
        this.store.setState(updater);
        if (options.structural !== false) this.recomputeOverlay();
    }

    /**
     * Registers methods dynamically contributed by plugins.
     * These methods are attached both to `api.methods` and directly to `api`.
     * @param methods - Methods to register.
     * @returns Cleanup callback to unregister the methods.
     * @api
     */
    public registerMethods(methods: Record<string, unknown>): () => void {
        this.assertActive();
        const registeredKeys: string[] = [];
        for (const [key, value] of Object.entries(methods)) {
            this.methods[key] = value;
            (this as unknown as Record<string, unknown>)[key] = value;
            registeredKeys.push(key);
        }
        return () => {
            for (const key of registeredKeys) {
                delete this.methods[key];
                delete (this as unknown as Record<string, unknown>)[key];
            }
        };
    }

    /** Returns the current ephemeral scroll position (not part of Store state). */
    public getScrollPosition(): ScrollPosition {
        return this.scrollPosition;
    }

    /**
     * Requests the adapter to update the native scroll position.
     * @param position - Partial scroll coordinates to set.
     * @api
     */
    public scrollTo(position: Partial<ScrollPosition>): void {
        this.assertActive();
        const nextPosition: ScrollPosition = { ...this.scrollPosition, ...position };
        if (
            nextPosition.scrollTop === this.scrollPosition.scrollTop &&
            nextPosition.scrollLeft === this.scrollPosition.scrollLeft
        )
            return;
        this.scrollPosition = nextPosition;
        this.events.emit("scrollTo", nextPosition);
    }

    /**
     * Returns the flat array of visible leaf columns.
     *
     * A column is visible when it is not explicitly `hidden`. In `'single'` group
     * column mode with active grouping, all grouped columns except the primary
     * one are hidden.
     */
    private getVisibleLeafColumns(): ColumnLeafDef<T>[] {
        const state = this.getState();
        return flattenColumns(state.columns).filter((column) => {
            if (column.hidden) return false;
            if (state.groupBy.length > 0 && state.groupColumnMode === "single") {
                const isGrouped = state.groupBy.some((field) => column.id === field || column.field === field);
                if (isGrouped) {
                    const primary = state.groupBy[0];
                    return column.id === primary || column.field === primary;
                }
            }
            return true;
        });
    }

    public getViewportData(): ViewportData<T> {
        const state = this.getState();
        const processedData = this.getProcessedData();
        const width = state.viewport.width;
        const scrollLeft = this.scrollPosition.scrollLeft;

        // Column grouping: the working set for virtualization is the FLAT
        // array of leaf columns. The hierarchy lives in `state.columns`;
        // groups are projected onto the visible leaf order in `columnGroups`
        // so adapters can render stacked group header rows.
        const visibleColumns = this.getVisibleLeafColumns();
        const columnGroups = getColumnGroups(state.columns, (leaf) => visibleColumns.includes(leaf));

        // Pre-compute group layout metadata for adapters:
        //  - `headerRowCount`: number of group header rows above the leaf row
        //  - `columnGroupDepth`: maps each leaf column's flat visible index to
        //    the deepest group depth that covers it (used to detect gap rows)
        const headerRowCount = columnGroups.reduce((depth, group) => Math.max(depth, group.depth), -1) + 1;
        const columnGroupDepth = new Map<number, number>();
        for (const groupView of columnGroups) {
            for (let i = groupView.startIndex; i < groupView.endIndex; i++) {
                const prev = columnGroupDepth.get(i) ?? -1;
                if (groupView.depth > prev) columnGroupDepth.set(i, groupView.depth);
            }
        }

        // Partition into three groups, preserving definition order within each.
        const pinnedLeft = visibleColumns.filter((c) => c.pinned === "left");
        const scrollable = visibleColumns.filter((c) => !c.pinned);
        const pinnedRight = visibleColumns.filter((c) => c.pinned === "right");

        // Pinned widths are computed first. Pinned columns are typically
        // fixed-width (no flex), so getColumnOffsets returns correct sizes
        // regardless of the viewportWidth argument — letting us derive the
        // scrollable viewport width before sizing any flex columns.
        const pinnedLeftOffsets = this.virtualizer.getColumnOffsets(pinnedLeft, width);
        const pinnedLeftWidth = pinnedLeftOffsets.reduce((sum, item) => sum + item.size, 0);
        const pinnedRightOffsets = this.virtualizer.getColumnOffsets(pinnedRight, width);
        const pinnedRightWidth = pinnedRightOffsets.reduce((sum, item) => sum + item.size, 0);

        // Effective viewport for the scrollable section: pinned columns take space.
        const scrollableViewWidth = Math.max(0, width - pinnedLeftWidth - pinnedRightWidth);

        const scrollableOffsets = this.virtualizer.getColumnOffsets(scrollable, scrollableViewWidth);
        const scrollableWidth = scrollableOffsets.reduce((sum, item) => sum + item.size, 0);
        const totalWidth = pinnedLeftWidth + scrollableWidth + pinnedRightWidth;

        // Virtual range for the scrollable section only.
        //
        // Pass pre-computed scrollableOffsets to avoid a second (iterative)
        // flex-distribution pass — getColumnRange would otherwise recompute
        // all column widths from scratch via getColumnOffsets.
        //
        // Span-aware expansion: a `colSpan` origin may sit BEFORE the window
        // while covering into it, and a span starting inside may extend PAST
        // the right edge. Expand the shared window left (bounded lookback for
        // origins) and right (max declared static span) so every visible row
        // can anchor its spans without clipping. Per-row dynamic spans that
        // reach further are handled by the adapter via `getRowSpans` over the
        // full `leafColumns` below.
        const baseColumnRange = scrollable.length
            ? this.virtualizer.getColumnRange(scrollable, scrollLeft, scrollableViewWidth, scrollableOffsets)
            : { start: 0, end: 0 };
        const columnRange = Grid.expandColumnRangeForSpans(scrollable, baseColumnRange);

        const hasVariable: boolean = this.virtualizer.hasVariableHeights;
        const grouped: TreeRowNode<T>[] = this.getDisplayGroupedRows();
        const rowCount: number = grouped.length > 0 ? grouped.length : processedData.length;
        const pinnedBottomRows: PinnedBottomRow<T>[] = [];
        const bodyViewportHeight: number = Math.max(
            0,
            state.viewport.height - state.headerRowHeight * (headerRowCount + 1),
        );
        for (const provider of this.pinnedBottomRowProviders) {
            pinnedBottomRows.push(
                ...provider({
                    rows: grouped,
                    scrollTop: this.scrollPosition.scrollTop,
                    viewportHeight: state.viewport.height,
                    bodyViewportHeight,
                    rowHeight: state.rowHeight,
                }),
            );
        }
        const rowRange: Range = this.virtualizer.getRowRange(
            rowCount,
            this.scrollPosition.scrollTop,
            state.viewport.height,
            hasVariable,
        );
        // The rows that actually intersect the viewport (no overscan): the
        // adapter binds them eagerly so a recycled node never shows the data
        // of a different row.
        const visibleRowRange: Range = this.virtualizer.getVisibleRowRange(
            rowCount,
            this.scrollPosition.scrollTop,
            state.viewport.height,
        );

        const rowOffsets: number[] | undefined =
            hasVariable && grouped.length === 0
                ? Array.from({ length: rowRange.end - rowRange.start }, (_: unknown, i: number): number =>
                      this.virtualizer.getRowTop(rowRange.start + i, processedData.length),
                  )
                : undefined;
        const rowHeights: number[] | undefined =
            hasVariable && grouped.length === 0
                ? Array.from({ length: rowRange.end - rowRange.start }, (_: unknown, i: number): number =>
                      this.virtualizer.getRowHeight(rowRange.start + i),
                  )
                : undefined;

        // Offset composition:
        //   pinned-left: absolute from 0
        //   scrollable: shifted by pinnedLeftWidth
        //   pinned-right: shifted by pinnedLeftWidth + scrollableWidth
        const pinnedLeftColumns = pinnedLeft.map((column, i) => {
            const item = pinnedLeftOffsets[i];
            return { column, index: visibleColumns.indexOf(column), offset: item.offset, width: item.size };
        });

        const columns = scrollable.slice(columnRange.start, columnRange.end).map((column, i) => {
            const columnIndex = columnRange.start + i;
            const item = scrollableOffsets[columnIndex];
            return {
                column,
                index: visibleColumns.indexOf(column),
                offset: pinnedLeftWidth + item.offset,
                width: item.size,
            };
        });

        const pinnedRightColumns = pinnedRight.map((column, i) => {
            const item = pinnedRightOffsets[i];
            return {
                column,
                index: visibleColumns.indexOf(column),
                offset: pinnedLeftWidth + scrollableWidth + item.offset,
                width: item.size,
            };
        });

        return {
            rows: (grouped.length > 0 ? grouped : (processedData as unknown as TreeRowNode<T>[]))
                .slice(rowRange.start, rowRange.end)
                .map((row, index) => {
                    const rowIndex: number = rowRange.start + index;
                    if (grouped.length > 0) {
                        const node = row as TreeRowNode<T>;
                        if (node.type === "group") {
                            return {
                                id: node.id,
                                data: undefined,
                                index: rowIndex,
                                level: node.level,
                                type: "group",
                                group: node,
                                offset: rowIndex * state.rowHeight,
                                height: state.rowHeight,
                            };
                        }
                        return {
                            id: node.id,
                            data: node.data,
                            index: rowIndex,
                            level: node.level,
                            type: "leaf",
                            group: node.parent,
                            offset: rowIndex * state.rowHeight,
                            height: state.rowHeight,
                        };
                    }
                    const data = row as T;
                    return {
                        id: this.getRowId(data, rowIndex),
                        data,
                        index: rowIndex,
                        level: 0,
                        type: "leaf",
                        group: undefined,
                        offset: rowOffsets ? (rowOffsets[index] as number) : rowIndex * state.rowHeight,
                        height: rowHeights ? (rowHeights[index] as number) : state.rowHeight,
                    };
                }),
            pinnedBottomRows,
            columns,
            pinnedLeftColumns,
            pinnedRightColumns,
            leafColumns: scrollable,
            pinnedLeftLeafColumns: pinnedLeft,
            pinnedRightLeafColumns: pinnedRight,
            columnOffsets: scrollableOffsets,
            pinnedLeftOffsets,
            pinnedRightOffsets,
            columnGroups,
            headerRowCount,
            columnGroupDepth,
            rowRange,
            visibleRowRange,
            columnRange,
            rowOffsets,
            rowHeights,
            totalWidth,
            totalHeight: this.virtualizer.getTotalHeight(rowCount),
        };
    }

    /**
     * Expands the shared scrollable column window so `colSpan` origins stay
     * anchored during horizontal scrolling.
     *
     * Left: bounded lookback (`MAX_SPAN_LOOKBACK`) while any visible leaf
     * declares `colSpan` — covers spans that start before the window and
     * bleed into it. Right: extends past the window by the largest declared
     * static span minus one, so a span starting on the last visible leaf is
     * not clipped. Dynamic per-row spans beyond these bounds resolve in the
     * adapter via `getRowSpans` over the full `leafColumns`.
     *
     * @param scrollable - Ordered scrollable leaf columns.
     * @param range - Base virtual window from the virtualizer.
     * @returns Expanded `[start, end)` window, clamped to the group.
     */
    private static expandColumnRangeForSpans<T>(
        scrollable: ColumnLeafDef<T>[],
        range: { start: number; end: number },
    ): { start: number; end: number } {
        if (scrollable.length === 0) return { start: 0, end: 0 };
        let hasSpan: boolean = false;
        let maxStaticSpan: number = 1;
        for (let i: number = 0; i < scrollable.length; i += 1) {
            const declared: unknown = scrollable[i].colSpan;
            if (declared === undefined) continue;
            hasSpan = true;
            if (typeof declared === "number" && Number.isFinite(declared)) {
                const span: number = Math.floor(declared);
                if (span > maxStaticSpan) maxStaticSpan = span;
            }
        }
        if (!hasSpan) return { start: range.start, end: range.end };
        const lookback: number = 64;
        const start: number = Math.max(0, range.start - lookback);
        const end: number = Math.min(scrollable.length, Math.max(range.end, range.end + maxStaticSpan - 1));
        return { start, end };
    }

    /**
     * Resolves the per-row span layout for one pin group of the body.
     *
     * Thin entry point over `getRowSpans` bound to this grid's row identity
     * (`getRowId`): computes merged widths and covered cells for the given
     * row across the FULL leaf group (`ViewportData.leafColumns` /
     * `columnOffsets` for the scrollable section, pinned siblings likewise).
     * Adapters call this per visible row instead of re-implementing span math;
     * results are memoized per row/column-set by the caller for 60 FPS scroll.
     *
     * @param data - Raw row data object.
     * @param index - Zero-based row index in the processed dataset.
     * @param columns - Full ordered leaves of one pin group.
     * @param offsets - Pre-computed absolute geometry for `columns`.
     * @returns Per-row span layout for the group.
     * @api
     */
    public getRowSpans(
        data: T,
        index: number,
        columns: ColumnLeafDef<T>[],
        offsets: { offset: number; size: number }[],
    ): RowSpanLayout {
        return getRowSpans(data, index, (row: T, rowIndex: number) => this.getRowId(row, rowIndex), columns, offsets);
    }

    /**
     * Resolves the normalized horizontal span of a single body cell.
     *
     * Entry point over `resolveColSpan` bound to this grid's row identity:
     * clips the declared `colSpan` to the pin group (`columnCount` leaves)
     * and falls back to `1` for invalid declarations or resolver errors.
     *
     * @param data - Raw row data object.
     * @param index - Zero-based row index in the processed dataset.
     * @param column - Column definition being evaluated.
     * @param columnIndex - Position of the column in the visible leaf layout.
     * @param columnCount - Total number of visible leaves in the pin group.
     * @returns Normalized span width in columns (`1` = no merge).
     * @api
     */
    public resolveColSpan(
        data: T,
        index: number,
        column: ColumnLeafDef<T>,
        columnIndex: number,
        columnCount: number,
    ): number {
        return resolveColSpan(
            data,
            index,
            (row: T, rowIndex: number) => this.getRowId(row, rowIndex),
            column,
            columnIndex,
            columnCount,
        );
    }

    public getProcessedData(options: PipelineRunOptions = {}): T[] {
        // Pipeline: raw data -> filter engine -> processors (sort, ...) -> virtualization.
        // Cache is invalidated by setData / setColumns / filter changes / processor
        // registration. During scroll the pipeline is NOT re-run — critical
        // optimization for DOM Pool operation with large row counts.
        const useCache: boolean = (options.excludeStages?.length ?? 0) === 0;
        if (useCache && this.processedDataCache !== null) return this.processedDataCache;
        performance.mark("omnigrid.processedData.start");
        const state: GridState<T> = this.getState();
        const filtered: T[] = this.getFilteredData();
        const legacyProcessed: T[] = [...this.dataProcessors].reduce((data, processor) => processor(data), filtered);
        const result: T[] = this.pipeline.process(legacyProcessed, state, options);
        if (useCache) this.processedDataCache = result;
        performance.mark("omnigrid.processedData.end");
        performance.measure("OmniGrid getProcessedData pipeline", "omnigrid.processedData.start", "omnigrid.processedData.end");
        return result;
    }

    /**
     * Returns the active dataset consumed by the virtualizer and DOM pool.
     * When grouping or a custom row model is active, returns the transformed rows;
     * otherwise returns the processed data rows.
     * @api
     */
    public getRows(): unknown[] {
        const customRows: TreeRowNode<T>[] = this.getDisplayGroupedRows();
        return customRows && customRows.length > 0 ? customRows : this.getProcessedData();
    }

    private getDisplayGroupedRows(): TreeRowNode<T>[] {
        const source: TreeRowNode<T>[] = this.getGroupedRows();
        if (source.length === 0 || this.groupedRowProcessors.size === 0) return source;
        if (this.decoratedGroupedRowsSource === source && this.decoratedGroupedRowsCache !== null) {
            return this.decoratedGroupedRowsCache;
        }
        let rows: TreeRowNode<T>[] = source;
        for (const processor of this.groupedRowProcessors) {
            rows = processor(rows);
        }
        this.decoratedGroupedRowsSource = source;
        this.decoratedGroupedRowsCache = rows;
        return rows;
    }

    /**
     * Returns the flattened `TreeRowNode[]` consumed by the virtualizer when
     * grouping is active. Rebuilds the tree + aggregates only when the
     * structural revision changes (data / columns / groupBy / expanded state).
     *
     * @returns The flattened group/data rows, empty when grouping is disabled.
     * @api
     */
    public getGroupedRows(): TreeRowNode<T>[] {
        const state = this.getState();
        if (!state.groupBy || state.groupBy.length === 0) {
            this.groupedRowsCache = null;
            this.groupedRowsRevision = -1;
            return [];
        }

        const revision = this.getRevision();
        if (this.groupedRowsCache !== null && this.groupedRowsRevision === revision) {
            return this.groupedRowsCache;
        }

        const processed = this.getProcessedData();
        const root = buildGroupTree(processed, state.groupBy, state.expandedGroups, this.resolveRowId);
        if (!root) return [];

        const aggregations = Object.fromEntries(this.aggregationFuncs);
        computeAggregations(root, aggregations);
        const flat = flattenTree(root, state.expandedGroups);

        this.groupedRowsCache = flat;
        this.groupedRowsRevision = revision;
        return flat;
    }

    /**
     * Sets the grouping fields. Replaces any existing grouping and resets the
     * expanded state to all-expanded. Scroll position is reset to the top.
     *
     * @param fields - Grouping fields in nesting order, or empty/null to disable grouping.
     * @api
     */
    public setGroupBy(fields: string[] | null | undefined, expandedGroups?: Record<string, boolean>): void {
        this.assertActive();
        const next: string[] = fields ?? [];
        const state = this.getState();
        const changed =
            next.length !== state.groupBy.length ||
            next.some((field, index) => field !== state.groupBy[index]) ||
            JSON.stringify(expandedGroups ?? {}) !== JSON.stringify(state.expandedGroups);
        if (!changed) return;
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        this.revision += 1;
        this.store.setState({ groupBy: next, expandedGroups: expandedGroups ?? {} });
        this.scrollTo({ scrollTop: 0 });
        this.recomputeOverlay();
    }

    /**
     * Toggles the expanded state of a single group.
     *
     * @param groupId - Stable group id (the `id` field of a `GroupRowNode`).
     * @api
     */
    public toggleGroup(groupId: string): void {
        this.assertActive();
        const state = this.getState();
        // `undefined` means expanded, so toggling an unmarked group collapses it.
        const next: Record<string, boolean> = { ...state.expandedGroups };
        next[groupId] = state.expandedGroups[groupId] === false;
        this.groupedRowsCache = null;
        this.revision += 1;
        this.store.setState({ expandedGroups: next });
    }

    /** Expands every group. @api */
    public expandAll(): void {
        this.assertActive();
        const state = this.getState();
        const next: Record<string, boolean> = { ...state.expandedGroups };
        this.getGroupedRows()
            .filter((row): row is GroupRowNode<T> => row.type === "group")
            .forEach((group) => {
                next[group.id] = true;
            });
        this.groupedRowsCache = null;
        this.revision += 1;
        this.store.setState({ expandedGroups: next });
    }

    /** Collapses every group. @api */
    public collapseAll(): void {
        this.assertActive();
        const state = this.getState();
        const next: Record<string, boolean> = { ...state.expandedGroups };
        this.getGroupedRows()
            .filter((row): row is GroupRowNode<T> => row.type === "group")
            .forEach((group) => {
                next[group.id] = false;
            });
        this.groupedRowsCache = null;
        this.revision += 1;
        this.store.setState({ expandedGroups: next });
    }

    /** Replaces the expanded-state map for groups. @api */
    public setExpandedGroups(expandedGroups: Record<string, boolean>): void {
        this.assertActive();
        const state = this.getState();
        const next = { ...expandedGroups };
        const changed = JSON.stringify(next) !== JSON.stringify(state.expandedGroups);
        if (!changed) return;
        this.groupedRowsCache = null;
        this.revision += 1;
        this.store.setState({ expandedGroups: next });
    }

    /**
     * Registers column id -> aggregation function mappings. Called by
     * aggregation plugins (e.g. `@omnigrid/aggregation-plugin`). Replaces any
     * previously registered functions.
     * @param funcs - Column id to aggregation function map.
     * @returns Unregister function.
     * @api
     */
    public registerAggregationFuncs(funcs: Record<string, AggregationFunc<T>>): () => void {
        this.assertActive();
        for (const [key, func] of Object.entries(funcs)) {
            this.aggregationFuncs.set(key, func);
        }
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        const registeredKeys = Object.keys(funcs);
        const unregister = (): void => {
            for (const key of registeredKeys) {
                this.aggregationFuncs.delete(key);
            }
            this.groupedRowsCache = null;
            this.groupedRowsRevision = -1;
            this.revision += 1;
        };
        return unregister;
    }

    /** Configures the group column UI mode and header. @api */
    public setGroupColumnConfig(config: {
        mode: "single" | "perLevel";
        header?: string;
        showChildCount?: boolean;
        groupRowRenderer?: any;
    }): void {
        this.assertActive();
        const state = this.getState();
        const nextMode = config.mode ?? state.groupColumnMode;
        const nextHeader = config.header ?? state.groupColumnHeader;
        const nextShowChildCount = config.showChildCount ?? state.showChildCount;
        const nextGroupRowRenderer =
            config.groupRowRenderer === null ? undefined : (config.groupRowRenderer ?? state.groupRowRenderer);
        if (
            state.groupColumnMode === nextMode &&
            state.groupColumnHeader === nextHeader &&
            state.showChildCount === nextShowChildCount &&
            state.groupRowRenderer === nextGroupRowRenderer
        )
            return;
        this.revision += 1;
        this.store.setState({
            groupColumnMode: nextMode,
            groupColumnHeader: nextHeader,
            showChildCount: nextShowChildCount,
            groupRowRenderer: nextGroupRowRenderer,
        });
    }
    /** Sets or clears the custom group row renderer. @api */
    public setGroupRowRenderer(): void {
        // Group row rendering is handled by plugins/adapters.
    }

    public getFilteredData(): T[] {
        if (this.filteredDataCache !== null) return this.filteredDataCache;
        const state: GridState<T> = this.getState();
        let data: T[] = applyFilterModel(state.data, this.filterModel, state.columns);
        if (state.quickFilter) {
            data = applyQuickFilter(data, state.quickFilter, state.columns);
        }
        this.filteredDataCache = data;
        return this.filteredDataCache;
    }

    private static cloneFilterModel(model: FilterModel): FilterModel {
        const clone: FilterModel = {};
        for (const [key, entry] of Object.entries(model)) {
            const conditions: FilterCondition[] = entry.conditions.map((condition) => ({ ...condition }));
            clone[key] = entry.logic ? { conditions, logic: entry.logic } : { conditions };
        }
        return clone;
    }

    /**
     * Shallow structural comparison of two filter models. Conditions are
     * compared by operator and operands so an equivalent re-applied model is
     * detected without allocating a canonical string form.
     */
    private static filterModelsEqual(left: FilterModel, right: FilterModel): boolean {
        const leftKeys: string[] = Object.keys(left);
        const rightKeys: string[] = Object.keys(right);
        if (leftKeys.length !== rightKeys.length) return false;
        for (const key of leftKeys) {
            const a: ColumnFilterModel | undefined = left[key];
            const b: ColumnFilterModel | undefined = right[key];
            if (!a || !b) return false;
            if (a.logic !== b.logic) return false;
            if (a.conditions.length !== b.conditions.length) return false;
            for (let index = 0; index < a.conditions.length; index += 1) {
                const ca: FilterCondition = a.conditions[index]!;
                const cb: FilterCondition = b.conditions[index]!;
                if (ca.operator !== cb.operator) return false;
                if (!Object.is(ca.value, cb.value)) return false;
                if (!Object.is(ca.valueTo, cb.valueTo)) return false;
                if (!Object.is(ca.caseSensitive, cb.caseSensitive)) return false;
            }
        }
        return true;
    }

    public setFilterModel(model: FilterModel): void {
        this.assertActive();
        const next: FilterModel = {};
        for (const [key, entry] of Object.entries(Grid.cloneFilterModel(model))) {
            if (entry.conditions.length > 0) next[key] = entry;
        }
        // Repeated writes of an equivalent model (e.g. a controlled prop
        // re-applied on every render) must not trigger stateChange/filterChanged.
        if (Grid.filterModelsEqual(this.filterModel, next)) return;
        this.filterModel = next;
        this.filteredDataCache = null;
        this.processedDataCache = null;
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        this.revision += 1;
        this.scrollTo({ scrollTop: 0 });
        // The filter model lives outside the Store, so force a repaint notification.
        this.store.setState({}, { force: true });
        this.recomputeOverlay();
        this.events.emit("filterChanged", this.getFilterModel());
    }

    public getFilterModel(): FilterModel {
        return Grid.cloneFilterModel(this.filterModel);
    }

    public setColumnFilter(field: string, condition: FilterCondition | null): void {
        this.assertActive();
        const next: FilterModel = this.getFilterModel();
        if (condition === null || !isActiveCondition(condition)) {
            if (!(field in next)) return;
            delete next[field];
        } else {
            const entry: ColumnFilterModel = { conditions: [{ ...condition }] };
            next[field] = entry;
        }
        this.setFilterModel(next);
    }

    public clearFilters(): void {
        this.assertActive();
        if (Object.keys(this.filterModel).length === 0) return;
        this.setFilterModel({});
    }

    /**
     * Sets the global quick filter query string. The query is split on commas
     * and matched case-insensitively against every column whose `searchable`
     * property is not `false`, using the column's `valueGetter` when present.
     * An empty string clears the quick filter. Emits `quickFilterChanged`.
     * @param query - The quick filter query.
     * @api
     */
    public setQuickFilter(query: string): void {
        this.assertActive();
        const nextQuery: string = query ?? "";
        if (this.store.getState().quickFilter === nextQuery) return;
        this.filteredDataCache = null;
        this.processedDataCache = null;
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        this.revision += 1;
        this.store.setState({ quickFilter: nextQuery });
        this.scrollTo({ scrollTop: 0 });
        this.recomputeOverlay();
        this.events.emit("quickFilterChanged", nextQuery);
    }

    /**
     * Returns the current global quick filter query string.
     * @returns The active quick filter query string.
     * @api
     */
    public getQuickFilter(): string {
        return this.store.getState().quickFilter;
    }

    public registerFilterMenu(): () => void {
        this.assertActive();
        this.filterMenuProviders += 1;
        this.refresh();
        let removed: boolean = false;
        return () => {
            if (removed) return;
            removed = true;
            this.filterMenuProviders -= 1;
            if (!this.destroyed) this.refresh();
        };
    }

    public hasFilterMenu(): boolean {
        return this.filterMenuProviders > 0;
    }

    public requestFilterMenu(columnId: string, anchor: UIPopupAnchor): void {
        this.assertActive();
        this.events.emit("filterMenuRequest", { columnId, anchor });
    }

    public openPopup(descriptor: UIPopupDescriptor): void {
        this.assertActive();
        this.popups.open(descriptor);
    }

    public closePopup(): void {
        this.assertActive();
        this.popups.close();
    }

    public getPopup(): UIPopupDescriptor | null {
        return this.popups.get();
    }

    public getRowId(row: T, index: number): RowId {
        return this.resolveRowId(row, index);
    }

    public isCellEditable(rowId: RowId, columnId: string, knownRowIndex?: number): boolean {
        this.assertActive();
        const rows: T[] = this.getProcessedData();
        const rowIndex: number =
            knownRowIndex !== undefined &&
            rows[knownRowIndex] !== undefined &&
            this.resolveRowId(rows[knownRowIndex], knownRowIndex) === rowId
                ? knownRowIndex
                : rows.findIndex((row, index) => this.resolveRowId(row, index) === rowId);
        if (rowIndex < 0) return false;
        const row: T = rows[rowIndex];
        const column: ColumnLeafDef<T> | undefined = this.getLeafColumn(columnId);
        if (!row || !column || column.field === undefined || column.valueGetter !== undefined) return false;

        const rule: EditablePredicate<T> | undefined = column.editable ?? this.editableRule;
        if (rule === undefined) return false;
        if (typeof rule === "boolean") return rule;
        return rule({ row, value: getCellValue(row, column), rowIndex, column });
    }

    public setEditable(editable?: EditablePredicate<T>): void {
        this.assertActive();
        if (this.editableRule === editable) return;
        this.editableRule = editable;
        this.store.setState({}, { force: true });
        const editingCell: EditingCell | null = this.getState().editingCell;
        if (editingCell && !this.isCellEditable(editingCell.rowId, editingCell.columnId, editingCell.rowIndex)) {
            this.cancelEdit();
            return;
        }
        this.events.emit("cellsRefresh", {});
    }

    public setActiveCell(activeCell: GridState<T>["activeCell"]): void {
        this.assertActive();
        const current: GridState<T>["activeCell"] = this.getState().activeCell;
        if (
            current?.rowIndex === activeCell?.rowIndex &&
            current?.columnId === activeCell?.columnId
        ) {
            return;
        }
        this.store.setState({ activeCell });
        this.refreshActiveCellColumns(current, activeCell);
    }

    public startEdit(rowId: RowId, columnId: string, knownRowIndex?: number): boolean {
        this.assertActive();
        if (!this.isCellEditable(rowId, columnId, knownRowIndex)) return false;
        const rows: T[] = this.getProcessedData();
        const rowIndex: number =
            knownRowIndex !== undefined &&
            rows[knownRowIndex] !== undefined &&
            this.resolveRowId(rows[knownRowIndex], knownRowIndex) === rowId
                ? knownRowIndex
                : rows.findIndex((row, index) => this.resolveRowId(row, index) === rowId);
        const row: T | undefined = rows[rowIndex];
        const column: ColumnLeafDef<T> | undefined = this.getLeafColumn(columnId);
        if (row === undefined || !column) return false;

        const current: EditingCell | null = this.getState().editingCell;
        if (current?.rowId === rowId && current.columnId === columnId) return true;
        if (current) this.cancelEdit();
        const previousActiveCell: ActiveCell | null = this.getState().activeCell;
        const value: unknown = getCellValue(row, column);
        const editingCell: EditingCell = {
            rowId,
            columnId,
            rowIndex,
            initialValue: value,
            draftValue: value,
        };
        this.store.setState({ activeCell: { rowIndex, columnId }, editingCell });
        this.events.emit("cellEditStart", editingCell);
        this.refreshActiveCellColumns(previousActiveCell, { rowIndex, columnId });
        return true;
    }

    private refreshActiveCellColumns(previous: ActiveCell | null, next: ActiveCell | null): void {
        const columnIds: string[] = Array.from(
            new Set([previous?.columnId, next?.columnId].filter((columnId): columnId is string => columnId !== undefined)),
        );
        this.events.emit("cellsRefresh", columnIds.length > 0 ? { columnIds } : {});
    }

    public updateDraft(value: unknown): void {
        this.assertActive();
        const editingCell: EditingCell | null = this.getState().editingCell;
        if (!editingCell) return;
        this.store.setState({ editingCell: { ...editingCell, draftValue: value, error: undefined } });
        this.events.emit("cellsRefresh", { columnIds: [editingCell.columnId] });
    }

    public commitEdit(): boolean {
        this.assertActive();
        const editingCell: EditingCell | null = this.getState().editingCell;
        if (!editingCell) return false;
        const rows: T[] = this.getProcessedData();
        const rowIndex: number = rows.findIndex((row, index) => this.resolveRowId(row, index) === editingCell.rowId);
        const row: T | undefined = rows[rowIndex];
        const column: ColumnLeafDef<T> | undefined = this.getLeafColumn(editingCell.columnId);
        if (row === undefined || !column || !this.isCellEditable(editingCell.rowId, editingCell.columnId, rowIndex)) {
            this.cancelEdit();
            return false;
        }

        const newValue: unknown = column.parseValue ? column.parseValue(editingCell.draftValue, row) : editingCell.draftValue;
        const validation: string | true | null | undefined = column.validateValue?.(newValue, row);
        if (validation !== undefined && validation !== null && validation !== true) {
            this.store.setState({ editingCell: { ...editingCell, error: validation } });
            this.events.emit("cellsRefresh", { columnIds: [editingCell.columnId] });
            return false;
        }

        const payload: EditCommitContext<T> = {
            rowId: editingCell.rowId,
            row,
            rowIndex,
            columnId: editingCell.columnId,
            oldValue: editingCell.initialValue,
            newValue,
        };
        this.store.setState({ editingCell: null });
        this.events.emit("cellEditCommit", payload);
        this.events.emit("cellsRefresh", { columnIds: [editingCell.columnId] });
        return true;
    }

    public cancelEdit(): void {
        this.assertActive();
        const editingCell: EditingCell | null = this.getState().editingCell;
        if (!editingCell) return;
        this.store.setState({ editingCell: null });
        this.events.emit("cellEditCancel", editingCell);
        this.events.emit("cellsRefresh", { columnIds: [editingCell.columnId] });
    }

    /**
     * Records the measured DOM height of a row (variable-height mode).
     * Returns the scrollTop correction (px) the adapter must apply to keep
     * the anchored row visually stable when rows above the viewport change.
     *
     * A height change is a GEOMETRY change, not a structural one: the row
     * content stays valid, so the grid does not bump its structural revision
     * (which would force the DOM pool to re-bind every visible row).
     * @param rowIndex - Zero-based index in the processed dataset.
     * @param height - Measured row height in pixels (must be finite and > 0).
     * @param options - Set `anchor: false` to suppress the built-in scroll
     * anchoring correction (the caller applies it later).
     * @api
     */
    public setRowHeight(rowIndex: number, height: number, options?: RowHeightUpdateOptions): number {
        this.assertActive();
        const count: number = this.getProcessedData().length;
        const scrollTop: number = this.scrollPosition.scrollTop;
        const previousHeight: number = this.virtualizer.getRowHeight(rowIndex);
        const correction: number = this.virtualizer.setRowHeight(rowIndex, height, scrollTop, count);
        if (this.virtualizer.getRowHeight(rowIndex) === previousHeight) return 0;
        if (options?.notify !== false) this.store.setState({}, { force: true });
        if (correction !== 0 && options?.anchor !== false) {
            this.scrollTo({ scrollTop: scrollTop + correction });
        }
        return correction;
    }

    /**
     * Removes a measured row height (falls back to the estimate).
     * Returns the scrollTop correction like `setRowHeight`.
     * @param rowIndex - Zero-based index in the processed dataset.
     * @param options - Set `anchor: false` to suppress the built-in scroll
     * anchoring correction (the caller applies it later).
     * @api
     */
    public resetRowHeight(rowIndex: number, options?: RowHeightUpdateOptions): number {
        this.assertActive();
        const count: number = this.getProcessedData().length;
        const scrollTop: number = this.scrollPosition.scrollTop;
        const correction: number = this.virtualizer.resetRowHeight(rowIndex, scrollTop, count);
        if (options?.notify !== false) this.store.setState({}, { force: true });
        if (correction !== 0 && options?.anchor !== false) {
            this.scrollTo({ scrollTop: scrollTop + correction });
        }
        return correction;
    }

    /** Removes all measured row heights (e.g. after `setColumns`). @api */
    public resetAllRowHeights(): void {
        this.assertActive();
        this.virtualizer.resetAllRowHeights();
        this.revision += 1;
        this.store.setState({}, { force: true });
    }

    /**
     * Updates structural grid metrics at runtime (e.g. the base row height when
     * a theme scales the whole grid). Recomputes the virtualizer geometry and
     * notifies Store subscribers so the host re-renders with the new layout.
     * @param metrics - Metrics to apply; omitted fields are left unchanged.
     * @api
     */
    public setMetrics(metrics: GridMetrics): void {
        this.assertActive();
        const nextScale: number | undefined = metrics.scale;
        const nextRowHeight: number | undefined = metrics.rowHeight;
        const nextHeaderRowHeight: number | null | undefined = metrics.headerRowHeight;
        let resolvedScale: number | undefined;
        if (nextScale !== undefined && Number.isFinite(nextScale) && nextScale > 0) {
            resolvedScale = nextScale;
        }
        const state: GridState<T> = this.getState();
        const nextBaseRowHeight: number = nextRowHeight ?? this.baseRowHeight;
        let nextBaseHeaderRowHeight: number | undefined = this.baseHeaderRowHeight;
        if (nextHeaderRowHeight === null) {
            nextBaseHeaderRowHeight = undefined;
        } else if (nextHeaderRowHeight !== undefined && Number.isFinite(nextHeaderRowHeight) && nextHeaderRowHeight > 0) {
            nextBaseHeaderRowHeight = nextHeaderRowHeight;
        }
        const hasMetricsChange: boolean =
            resolvedScale !== undefined || nextRowHeight !== undefined || nextHeaderRowHeight !== undefined;
        const resolvedRowHeight: number | undefined = hasMetricsChange
            ? Math.round(nextBaseRowHeight * (resolvedScale ?? state.scale))
            : undefined;
        const resolvedHeaderRowHeight: number | undefined = hasMetricsChange
            ? Math.round((nextBaseHeaderRowHeight ?? nextBaseRowHeight) * (resolvedScale ?? state.scale))
            : undefined;
        const scaleChanged: boolean = resolvedScale !== undefined && resolvedScale !== state.scale;
        const rowHeightChanged: boolean = resolvedRowHeight !== undefined && resolvedRowHeight !== state.rowHeight;
        const headerRowHeightChanged: boolean =
            resolvedHeaderRowHeight !== undefined && resolvedHeaderRowHeight !== state.headerRowHeight;
        this.baseRowHeight = nextBaseRowHeight;
        this.baseHeaderRowHeight = nextBaseHeaderRowHeight;
        if (!scaleChanged && !rowHeightChanged && !headerRowHeightChanged) return;
        if (scaleChanged || rowHeightChanged) {
            this.virtualizer.setBaseRowHeight(resolvedRowHeight ?? state.rowHeight);
        }
        this.store.setState({
            ...(resolvedScale !== undefined ? { scale: resolvedScale } : {}),
            ...(resolvedRowHeight !== undefined ? { rowHeight: resolvedRowHeight } : {}),
            ...(resolvedHeaderRowHeight !== undefined ? { headerRowHeight: resolvedHeaderRowHeight } : {}),
        });
    }

    /**
     * Returns the absolute vertical offset (px) of the top of a row,
     * accounting for variable heights. Falls back to `index * rowHeight`
     * when no measurements exist.
     * @param rowIndex - Zero-based index in the processed dataset.
     * @api
     */
    public getRowTop(rowIndex: number): number {
        const count: number = this.getProcessedData().length;
        return this.virtualizer.getRowTop(rowIndex, count);
    }

    /**
     * Returns the current (measured, resolved, or estimated) height of a row.
     * @param rowIndex - Zero-based index in the processed dataset.
     * @api
     */
    public getRowHeight(rowIndex: number): number {
        return this.virtualizer.getRowHeight(rowIndex);
    }

    private resolvePendingAutoColumns(data: T[]): GridState<T>["columns"] | undefined {
        if (!this.autoColumnsPending || data.length === 0) return undefined;

        const inferredColumns: ColumnLeafDef<T>[] = inferColumns(data, this.getColumnHeader, this.autoColumnHeaderMode);
        const inferredById: Map<string, ColumnLeafDef<T>> = new Map(inferredColumns.map((column) => [column.id, column]));
        const currentColumns: GridState<T>["columns"] = this.store.getState().columns;
        const currentIds: Set<string> = new Set();
        const mergedColumns: GridState<T>["columns"] = [];

        currentColumns.forEach((currentColumn) => {
            const inferredColumn: ColumnLeafDef<T> | undefined = inferredById.get(currentColumn.id);
            if (inferredColumn && !isColumnGroup(currentColumn)) {
                mergedColumns.push({
                    ...inferredColumn,
                    ...currentColumn,
                    id: inferredColumn.id,
                    field: inferredColumn.field,
                    header: inferredColumn.header,
                });
            } else {
                mergedColumns.push(currentColumn);
            }
            currentIds.add(currentColumn.id);
        });

        inferredColumns.forEach((column) => {
            if (!currentIds.has(column.id)) mergedColumns.push(column);
        });

        this.autoColumnsPending = false;
        return mergedColumns;
    }

    public setData(data: T[] | null | undefined): void {
        this.assertActive();
        if (this.getState().editingCell) this.cancelEdit();
        this.loadError = undefined;
        this.hasData = data !== undefined && data !== null;
        const nextData: T[] = data ?? [];
        const inferredColumns: GridState<T>["columns"] | undefined = this.resolvePendingAutoColumns(nextData);
        this.filteredDataCache = null;
        this.processedDataCache = null;
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        this.virtualizer.resetAllRowHeights();
        this.revision += 1;
        const nextState: Partial<GridState<T>> = { data: nextData };
        if (inferredColumns !== undefined) {
            nextState.columns = applyWrapText(
                applyDefaultColumnDef(inferredColumns, this.defaultColumnDef),
                this.wrapTextAll,
            );
        }
        this.store.setState(nextState);
        this.events.emit("dataChange", nextData);
        this.recomputeOverlay();
    }

    /**
     * Chunk-append API for incremental data loading (infinite scroll, live
     * feeds). Concatenates `rows` onto the existing dataset inside the State
     * Store — the host does not need to re-send the whole array — then emits
     * a single `dataChange` with the combined result. A no-op for empty or
     * missing `rows`.
     */
    public appendData(rows: T[] | null | undefined): void {
        this.assertActive();
        if (!rows || rows.length === 0) return;
        const currentData: T[] = this.store.getState().data;
        const nextData: T[] = [...currentData, ...rows];
        const inferredColumns: GridState<T>["columns"] | undefined = this.resolvePendingAutoColumns(nextData);
        this.hasData = true;
        this.filteredDataCache = null;
        this.processedDataCache = null;
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        this.revision += 1;
        const nextState: Partial<GridState<T>> = { data: nextData };
        if (inferredColumns !== undefined) {
            nextState.columns = applyWrapText(
                applyDefaultColumnDef(inferredColumns, this.defaultColumnDef),
                this.wrapTextAll,
            );
        }
        this.store.setState(nextState);
        this.events.emit("dataChange", nextData);
        this.recomputeOverlay();
    }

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
    public applyTransaction(transaction: RowTransaction<T>): TransactionResult<T> {
        this.assertActive();

        const currentData: T[] = this.store.getState().data;

        const added: RowNode<T>[] = [];
        const updated: RowNode<T>[] = [];
        const removed: RowNode<T>[] = [];

        // Row indexes whose measured height must be discarded because the row
        // content changed (update) or the dataset size changed (add / remove).
        const affectedIndexes = new Set<number>();
        let structuralChange = false;

        // Resolves the id of a row object, preferring its current position so
        // index-based `getRowId` implementations keep matching existing rows.
        const resolveIdOf = (row: T): RowId => {
            const index: number = currentData.indexOf(row);
            return this.resolveRowId(row, index >= 0 ? index : -1);
        };

        // ---------- removals ----------
        const removeIds = new Set<RowId>();
        if (transaction.remove) {
            for (const item of transaction.remove) {
                removeIds.add(typeof item === "object" && item !== null ? resolveIdOf(item as T) : (item as RowId));
            }
        }

        const afterRemove: T[] = [];
        currentData.forEach((row, index) => {
            const id: RowId = this.resolveRowId(row, index);
            if (removeIds.has(id)) {
                removed.push({ id, index, data: row });
                affectedIndexes.add(index);
            } else {
                afterRemove.push(row);
            }
        });

        // ---------- updates ----------
        let nextData: T[] = afterRemove;
        if (transaction.update) {
            const updateIdToIndex = new Map<RowId, number>();
            afterRemove.forEach((row, index) => updateIdToIndex.set(this.resolveRowId(row, index), index));

            nextData = [...afterRemove];
            for (const row of transaction.update) {
                const id: RowId = resolveIdOf(row);
                const index: number | undefined = updateIdToIndex.get(id);
                if (index === undefined) continue;
                nextData[index] = row;
                updated.push({ id, index, data: row });
                affectedIndexes.add(index);
            }
        }

        // ---------- cell flash on update ----------
        if (this.cellFlash !== false && updated.length > 0) {
            const state = this.store.getState();
            const leafColumns = flattenColumns(state.columns).filter(
                (column): column is ColumnLeafDef<T> & { field: string | keyof T } =>
                    column.field !== undefined && column.cellFlash !== false,
            );
            // Lazy cleanup: drop entries older than the flash duration so the map
            // doesn't grow unboundedly and cells can re-flash later.
            const cutoff = Date.now() - this.cellFlash.durationMs;
            for (const [key, ts] of this.flashedCells) {
                if (ts < cutoff) {
                    this.flashedCells.delete(key);
                }
            }
            const now = Date.now();
            for (const { id, index, data: newRow } of updated) {
                const oldRow = currentData[index];
                if (oldRow === undefined) continue;
                for (const column of leafColumns) {
                    const oldValue = getCellValue(oldRow, column);
                    const newValue = getCellValue(newRow, column);
                    if (oldValue !== newValue) {
                        this.flashedCells.set(`${id}:${column.id}`, now);
                    }
                }
            }
            this.store.setState({ flashedCells: new Map(this.flashedCells) });
        }

        // ---------- adds ----------
        const insertAt: number = Math.min(Math.max(transaction.addIndex ?? nextData.length, 0), nextData.length);
        if (transaction.add) {
            transaction.add.forEach((row, position) => {
                const index: number = insertAt + position;
                const id: RowId = this.resolveRowId(row, index);
                nextData.splice(index, 0, row);
                added.push({ id, index, data: row });
                affectedIndexes.add(index);
            });
            structuralChange = true;
        }
        if (removed.length > 0) structuralChange = true;

        const changed = added.length > 0 || updated.length > 0 || removed.length > 0;
        if (!changed) {
            return { added, updated, removed };
        }

        // ---------- invalidate caches & patch the store ----------
        if (structuralChange) {
            // Adding or removing rows shifts every subsequent index, so the
            // index-based row-height registry can no longer be trusted row by row.
            this.virtualizer.resetAllRowHeights();
        } else {
            // Pure update: only the affected rows may have changed height.
            affectedIndexes.forEach((index) => this.virtualizer.rowHeights.reset(index));
        }

        this.filteredDataCache = null;
        this.processedDataCache = null;
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        this.revision += 1;
        this.store.setState({ data: nextData });
        this.events.emit("dataChange", nextData);
        this.recomputeOverlay();

        return { added, updated, removed };
    }

    public setViewport(viewport: Partial<ViewportState>): void {
        this.assertActive();
        const state = this.store.getState();
        const current = state.viewport;
        const nextViewport = { ...current, ...viewport };

        // isUnchanged compares against the ephemeral scrollPosition, NOT
        // the Store's stale scrollTop (which scroll-only updates never
        // write to). Comparing against Store.scrollTop would make every
        // return-to-zero a no-op: 0 === 0 → early return → scrollPosition
        // never updated → DomPool renders rows at the old offset → empty grid.
        const isUnchanged =
            nextViewport.width === current.width &&
            nextViewport.height === current.height &&
            nextViewport.scrollTop === this.scrollPosition.scrollTop &&
            nextViewport.scrollLeft === this.scrollPosition.scrollLeft;
        if (isUnchanged) return;

        // Update the ephemeral scroll position ONLY for properties explicitly
        // passed. Dimension-only updates (e.g. scrollbar-detection calling
        // `setViewport({ width })`) must NOT clobber scrollPosition with a
        // stale Store scrollTop — otherwise the DomPool syncs to the wrong
        // position until the next rAF tick, causing blank/half-empty grids
        // on rapid scroll-to-top.
        if (viewport.scrollTop !== undefined) {
            this.scrollPosition.scrollTop = viewport.scrollTop;
        }
        if (viewport.scrollLeft !== undefined) {
            this.scrollPosition.scrollLeft = viewport.scrollLeft;
        }

        // Only notify Store subscribers (e.g. React via useSyncExternalStore)
        // when dimensions change. Scroll-only updates must NOT trigger a
        // Store notification — otherwise every scroll frame re-renders React.
        const hasStructuralChange = nextViewport.width !== current.width || nextViewport.height !== current.height;

        if (hasStructuralChange) {
            // Dimension changes are structural for the DOM Pool: adapters use
            // the revision to force-rebind row geometry (pixel widths) that
            // was computed for the previous viewport size. Without this bump a
            // shrunken grid could keep rows at their old WIDE width, stretching
            // scrollWidth beyond the last column and leaving phantom empty
            // space to the right of the table.
            this.revision += 1;
            this.store.setState({ viewport: nextViewport });
        }

        this.events.emit("viewportChange", nextViewport);
    }

    /**
     * Coalesces `stateChange` into a single microtask per synchronous tick.
     *
     * A burst of synchronous state updates (e.g. a page change that writes both
     * the pagination slice and the dataset) collapses into ONE `stateChange`
     * carrying the final snapshot, instead of a stream of intermediate events.
     * Domain events (`dataChange`, `viewportChange`, `overlayChange`) stay
     * synchronous and precise.
     */
    private scheduleStateChange(): void {
        if (this.stateChangeScheduled) return;
        this.stateChangeScheduled = true;
        queueMicrotask(() => {
            this.stateChangeScheduled = false;
            if (this.destroyed) return;
            this.events.emit("stateChange", this.store.getState());
        });
    }

    /**
     * Repaints the current viewport: notifies Store subscribers that
     * visible rows and row classes (rowClassRules) may need rebinding
     * in a single batch. Increments revision so adapters can detect
     * structural changes.
     */
    public refresh(): void {
        this.assertActive();
        this.revision += 1;
        this.store.setState({}, { force: true });
    }

    /**
     * Requests an adapter refresh of visible cells without structural rebinding.
     * @param columnIds - Optional column IDs to refresh.
     * @api
     */
    public refreshCells(columnIds?: readonly string[]): void {
        this.assertActive();
        this.events.emit("cellsRefresh", { columnIds });
    }

    /**
     * Replaces the column definitions and optionally updates shared leaf-column defaults.
     * Width-only changes preserve processed data caches and the structural revision.
     *
     * @param columns - New column definitions.
     * @param defaultColumnDef - Updated defaults; pass `undefined` to clear existing defaults.
     * @api
     */
    public setColumns(columns: GridState<T>["columns"], defaultColumnDef?: DefaultColumnDef<T>): void {
        this.assertActive();
        if (arguments.length > 1) this.defaultColumnDef = defaultColumnDef;
        const nextColumns = applyWrapText(applyDefaultColumnDef(columns, this.defaultColumnDef), this.wrapTextAll);
        const sizingOnlyChange: boolean =
            arguments.length === 1 &&
            areColumnDefinitionsEqualExceptSizing(this.store.getState().columns, nextColumns) &&
            haveColumnSizingChanged(this.store.getState().columns, nextColumns);
        if (!sizingOnlyChange) {
            this.filteredDataCache = null;
            this.processedDataCache = null;
            this.groupedRowsCache = null;
            this.groupedRowsRevision = -1;
            this.revision += 1;
        }
        this.store.setState({
            columns: nextColumns,
        });
        this.recomputeOverlay();
    }

    public registerDataProcessor(processor: DataProcessor<T>): () => void {
        this.assertActive();
        this.dataProcessors.add(processor);
        this.processedDataCache = null;
        this.groupedRowsCache = null;
        this.groupedRowsRevision = -1;
        this.recomputeOverlay();
        const unregister = () => {
            this.dataProcessors.delete(processor);
            this.processedDataCache = null;
            if (!this.destroyed) this.recomputeOverlay();
        };
        return unregister;
    }

    public registerGroupedRowProcessor(processor: GroupedRowProcessor<T>): () => void {
        this.assertActive();
        this.groupedRowProcessors.add(processor);
        this.decoratedGroupedRowsSource = null;
        this.decoratedGroupedRowsCache = null;
        this.refresh();
        return () => {
            if (!this.groupedRowProcessors.delete(processor)) return;
            this.decoratedGroupedRowsSource = null;
            this.decoratedGroupedRowsCache = null;
            if (!this.destroyed) this.refresh();
        };
    }

    public registerPinnedBottomRowProvider(provider: PinnedBottomRowProvider<T>): () => void {
        this.assertActive();
        this.pinnedBottomRowProviders.add(provider);
        this.refresh();
        return () => {
            if (!this.pinnedBottomRowProviders.delete(provider)) return;
            if (!this.destroyed) this.refresh();
        };
    }

    public headerClick(columnId: string, multiSort = false): void {
        this.assertActive();
        this.events.emit("headerClick", { columnId, multiSort });
    }

    public rowClick(row: RowClickEvent<T>): void {
        this.assertActive();
        this.events.emit("rowClick", row);
    }

    public rowHover(row: RowHoverEvent<T>): void {
        this.assertActive();
        this.events.emit("rowHover", row);
    }

    public subscribe(listener: () => void): () => void {
        if (this.destroyed) return () => undefined;
        return this.store.subscribe(listener);
    }

    public on<EventName extends keyof GridEvents<T>>(
        event: EventName,
        listener: (payload: GridEvents<T>[EventName]) => void,
    ): () => void {
        this.assertActive();
        return this.events.on(event, listener);
    }

    public onAny(listener: (event: string, payload: unknown) => void): () => void {
        this.assertActive();
        return this.events.onAny(listener);
    }

    public emit<EventName extends keyof GridEvents<T>>(event: EventName, payload: GridEvents<T>[EventName]): void {
        this.assertActive();
        this.events.emit(event, payload);
    }

    public registerPlugin(plugin: GridPlugin<T>): () => void {
        this.assertActive();
        const cleanup = plugin.register(this);
        const unregister = () => {
            cleanup?.();
            this.cleanupPlugins.delete(unregister);
            if (this.pluginRegistrations.get(plugin) === unregister) this.pluginRegistrations.delete(plugin);
        };
        this.cleanupPlugins.add(unregister);
        this.pluginRegistrations.set(plugin, unregister);
        return unregister;
    }

    /**
     * Registers an element for the adapter to render in leaf column headers.
     * @param extension - Headless header contribution.
     * @returns Cleanup callback that unregisters this contribution.
     * @api
     */
    public registerHeaderExtension(extension: ColumnHeaderExtension<T>): () => void {
        this.assertActive();
        const registered: ColumnHeaderExtension<T> = { ...extension };
        this.headerExtensions.set(extension.id, registered);
        this.store.setState({}, { force: true });

        return () => {
            if (this.headerExtensions.get(extension.id) !== registered) return;
            this.headerExtensions.delete(extension.id);
            if (!this.destroyed) this.store.setState({}, { force: true });
        };
    }

    /**
     * Returns registered header contributions in priority and registration order.
     * @param position - Optional header region to filter by.
     * @returns The registered contributions for the requested region.
     * @api
     */
    public getHeaderExtensions(position?: ColumnHeaderExtensionPosition): ColumnHeaderExtension<T>[] {
        return Array.from(this.headerExtensions.values())
            .filter(
                (extension: ColumnHeaderExtension<T>) =>
                    position === undefined || (extension.position ?? "end") === position,
            )
            .sort(
                (left: ColumnHeaderExtension<T>, right: ColumnHeaderExtension<T>) =>
                    (left.priority ?? 0) - (right.priority ?? 0),
            );
    }

    /**
     * Reconciles the registered plugins with the given list: plugins missing from
     * the list are unregistered (their cleanup restores default behavior), new
     * ones are registered. Plugins already registered are left untouched.
     * When the set actually changes, the vertical scroll position is reset to
     * the top, since the plugin set redefines how rows are sourced.
     * @param plugins - The desired plugin set.
     */
    public setPlugins(plugins: GridPlugin<T>[] | null | undefined): void {
        this.assertActive();
        const next: GridPlugin<T>[] = plugins ?? [];
        let changed: boolean = false;
        Array.from(this.pluginRegistrations.entries()).forEach(([plugin, unregister]) => {
            if (!next.includes(plugin)) {
                unregister();
                changed = true;
            }
        });
        next.forEach((plugin) => {
            if (!this.pluginRegistrations.has(plugin)) {
                this.registerPlugin(plugin);
                changed = true;
            }
        });
        if (changed) {
            this.scrollTo({ scrollTop: 0 });
            this.refresh();
        }
    }

    public getSlotMounts(slot: SlotName): SlotMount<T>[] {
        return this.slots.getMounts(slot);
    }

    public showOverlay(options: OverlayOptions): void {
        this.assertActive();
        this.overlayManual = true;
        this.overlayState = {
            ...options,
            scope: options.scope ?? (options.type === "error" ? "full" : "bodyOnly"),
            blockScroll: options.blockScroll ?? false,
        };
        this.store.setState({ overlay: { ...this.overlayState } });
        this.events.emit("overlayChange", { ...this.overlayState });
    }

    public hideOverlay(): void {
        this.assertActive();
        this.overlayManual = false;
        this.recomputeOverlay();
    }

    public getOverlayState(): OverlayState {
        return { ...this.overlayState };
    }

    public setLoading(isLoading: boolean, error?: unknown): void {
        this.assertActive();
        const nextError: unknown = isLoading ? undefined : error;
        if (this.loading === isLoading && this.loadError === nextError) return;
        this.loading = isLoading;
        this.loadError = nextError;
        this.recomputeOverlay();
    }

    /**
     * Re-evaluates the overlay based on the current Data Pipeline state.
     *
     * Skipped when a manual overlay is active (set via `showOverlay`). The
     * Store is only updated when the overlay type actually changes — identical
     * evaluations are a no-op to avoid spurious React re-renders.
     */
    private recomputeOverlay(): void {
        if (this.destroyed) return;
        if (this.overlayManual) return;

        const state = this.store.getState();
        const loading = this.loading || !this.hasData;

        let processedData: T[] | undefined;
        if (!loading && this.loadError === undefined) {
            if (state.data.length === 0) {
                processedData = [];
            } else {
                processedData = this.getProcessedData();
            }
        }
        const type: OverlayType | null = evaluateAutoOverlay({
            loading,
            error: this.loadError,
            rawData: state.data,
            processedData: processedData ?? [],
        });
        const next: OverlayState = type
            ? {
                  type,
                  scope: type === "error" ? "full" : "bodyOnly",
                  blockScroll: false,
                  ...(type === "error" && this.loadError !== undefined ? { payload: this.loadError } : {}),
              }
            : { type };

        if (
            next.type !== this.overlayState.type ||
            next.payload !== this.overlayState.payload ||
            next.scope !== this.overlayState.scope ||
            next.blockScroll !== this.overlayState.blockScroll ||
            next.message !== this.overlayState.message ||
            next.component !== this.overlayState.component
        ) {
            this.overlayState = next;
            this.store.setState({ overlay: { ...next } });
            this.events.emit("overlayChange", { ...next });
        }
    }

    /** Monotonic counter for structural changes (refresh / data / columns). */
    public getRevision(): number {
        return this.revision;
    }

    public destroy(): void {
        if (this.destroyed) return;
        this.flashedCells.clear();
        this.cleanupPlugins.forEach((cleanup) => cleanup());
        this.cleanupPlugins.clear();
        this.dataProcessors.clear();
        this.groupedRowProcessors.clear();
        this.pinnedBottomRowProviders.clear();
        this.decoratedGroupedRowsSource = null;
        this.decoratedGroupedRowsCache = null;
        this.headerExtensions.clear();
        this.pipeline.clear();
        this.rowHierarchy = undefined;
        this.rowSelection = undefined;
        for (const key of Object.keys(this.methods)) {
            delete this.methods[key];
            delete (this as unknown as Record<string, unknown>)[key];
        }
        this.popups.close();
        this.filteredDataCache = null;
        this.processedDataCache = null;
        this.overlayState = { type: null };
        this.overlayManual = false;
        this.slots.clear();
        this.actions.clear();
        this.store.clear();
        this.events.clear();
        this.destroyed = true;
    }

    public getLicenseKey(): string | undefined {
        return this.licenseKey;
    }

    public isDestroyed(): boolean {
        return this.destroyed;
    }

    private assertActive(): void {
        if (this.destroyed) throw new Error("Grid has been destroyed");
    }

    private getLeafColumn(columnId: string): ColumnLeafDef<T> | undefined {
        const columns: ColumnDef<T>[] = this.getState().columns;
        if (this.leafColumnReference !== columns) {
            this.leafColumnReference = columns;
            this.leafColumnsById = new Map(
                flattenColumns(columns).map((column): [string, ColumnLeafDef<T>] => [column.id, column]),
            );
        }
        return this.leafColumnsById.get(columnId);
    }
}
