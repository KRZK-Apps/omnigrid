import {
    type CSSProperties,
    type ComponentType,
    type FocusEvent,
    type KeyboardEvent,
    type ReactNode,
    type UIEvent,
    createElement,
    createRef,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";

import type {
    ActiveCell,
    CellAlign,
    CellRenderParams,
    CellSpan,
    ColumnDropPosition,
    ColumnHeaderExtensionPosition,
    ColumnLeafDef,
    ColumnStyleParams,
    OverlayComponent as CoreOverlayComponent,
    OverlayComponentProps as CoreOverlayComponentProps,
    FilterModel,
    GridOptions,
    GridState,
    GroupRowNode,
    HeaderGroupRenderParams,
    HeaderRenderParams,
    HeaderStyle,
    OverlayScope,
    OverlayState,
    PooledRow,
    RowRenderParams,
    RowSpanLayout,
    RowStyle,
    SlotMount,
    SlotName,
    SlotPosition,
    SlotRenderContext,
    ViewportData,
} from "@omnigrid/core";
import {
    DomPool,
    getGridNavigationTarget,
    type GridApi,
    type RowClassRules,
    type RowId,
    createCellEditorDescriptor,
    flattenColumns,
    isActiveCondition,
} from "@omnigrid/core";

import { CellTooltipLayer, CellValidationTooltip } from "./cellTooltip.js";
import { type ContentBridge, contentToReactNode, hasRenderableContent } from "./content.js";
import { hasBoundedFillParentHeight, hasBoundedFlexHeight, hasExplicitFillParentHeight } from "./fillHeight.js";
import {
    getCollapsedGroupDisplay,
    getGroupColumnRole,
    getTreeDataLeafIndent,
    isGroupRowNode,
    poolGetRowId,
    renderGroupCellContent,
    renderGroupCellPlaceholder,
} from "./groupCell.js";
import { computeGroupSegments } from "./groupHeader.js";
import { renderDefaultOverlay } from "./overlays.js";
import { PooledRowPane } from "./pooledRow.js";
import { PopupHost } from "./popup.js";
import { OmnigridPortalContext, OmnigridPortalProvider, useOmnigridRootElement } from "./portalContext.js";
import type { ReactColumnLeafDef } from "./reactColumnDef.js";
import { createCellRoot } from "./reactRoot.js";
import { getRowRenderParams } from "./rowRenderParams.js";
import { resolveVerticalScrollbarWidth } from "./scrollbar.js";
import {
    type ResolvedColumnPresentation,
    getColumnPresentationValues,
    resolveCellClasses,
    resolveCellStyle,
    resolveColumnPresentation,
    resolveGroupHeaderClasses,
    resolveGroupHeaderStyle,
    resolveHeaderClasses,
    resolveHeaderStyle,
} from "./styling.js";
import type { PooledColumn, PooledRowCallbacks } from "./types.js";
import type {
    CellTooltipOptions,
    ControlRenderers,
    GridProps,
    OverlayComponent,
    OverlayComponentProps,
    SlotRendererRegistry,
} from "./types.js";
import { useGrid } from "./useGrid.js";

function getCellValue<T>(row: T, column: ColumnLeafDef<T>): unknown {
    if (column.valueGetter) return column.valueGetter(row);
    // `field` is `keyof T | string` (loose rows), so index via a string-keyed cast.
    if (column.field) return (row as Record<string, unknown>)[column.field as string];
    return undefined;
}

/** Returns the flat row array the virtualizer pools against: grouped rows when grouping, else raw data. */
function getPoolData<T>(grid: GridApi<T>): unknown[] {
    return grid.getRows();
}

const SLOT_POSITIONS: SlotPosition[] = ["start", "center", "end"];

/**
 * How long after the last scroll event row-height anchoring corrections remain
 * deferred, so they cannot fight active user input.
 */
const SCROLL_IDLE_WINDOW = 150;
/** Speed in pixels per millisecond at which scroll updates are committed synchronously. */
const FAST_SCROLL_VELOCITY: number = 2;
const FILL_ZERO_HEIGHT_FALLBACK: number = 300;
const AUTO_HEIGHT_MAX: number = 600;
const COLUMN_DRAG_TYPE = "application/x-omnigrid-column";

/**
 * Per-layer (DomPool + pane tracking) state for the three horizontal column
 * groups: pinned-left, scrollable, and pinned-right. The core's `ViewportData`
 * yields absolute (table-space) offsets; each layer translates those into its
 * own local coordinate space via `originX` (consumed by `PooledRowPane`).
 */
interface RowLayerState<T> {
    pool: DomPool<T> | null;
    panes: PooledRowPane<T>[];
    paneMap: WeakMap<object, PooledRowPane<T>>;
    pinnedPanes: Map<string, { element: HTMLDivElement; pane: PooledRowPane<T>; row: GroupRowNode<T> | null }>;
    pinnedRowsRevision: number;
    columns: PooledColumn<T>[];
    windowKey: string;
    revision: number;
    processed: unknown[] | null;
    originX: number;
    rowWidth: number;
    scrollTop: number;
    animationPositions: Map<RowId, number> | null;
    /**
     * Viewport data of the last pool sync. Row binds read the span layout from
     * it instead of re-computing `getViewportData()` per bound row — in
     * variable-height mode that call is O(window x log n) and used to be paid
     * once per row, once per layer, on every pool update.
     */
    viewport: ViewportData<T> | null;
}

interface ScrollSample {
    top: number;
    left: number;
    time: number;
    velocity: number;
}

function createRowLayerState<T>(): RowLayerState<T> {
    return {
        pool: null,
        panes: [],
        paneMap: new WeakMap(),
        pinnedPanes: new Map(),
        pinnedRowsRevision: -1,
        columns: [],
        windowKey: "",
        revision: -1,
        processed: null,
        originX: 0,
        rowWidth: 0,
        scrollTop: 0,
        animationPositions: null,
        viewport: null,
    };
}

/**
 * React adapter over the headless core.
 *
 * Rows are rendered via the DOM Pool: a fixed number of nodes that, on scroll,
 * only change `transform: translateY` (position) and update content in-place
 * (textContent / innerHTML / isolated createRoot) — without node creation
 * or React reconciliation on the scroll hot path.
 *
 * Scroll position is decoupled from React's render cycle: `Grid.setViewport`
 * for scroll-only updates does NOT notify the Store, so React does NOT
 * re-render on every scroll frame. React re-renders only on structural
 * changes (data, columns, dimensions) and column geometry changes (header only).
 *
 * Horizontally pinned columns each back onto their own `DomPool` whose rows
 * live in a `position: sticky` pane (a sibling of the scrollable content inside
 * the single scroll container). Sticky panes share the scroll container's
 * vertical scroll natively — no imperative `scrollTop` sync is required —
 * while staying fixed on the horizontal axis so pinned cells never leave the
 * viewport. Each pane renders only its column group, translating the core's
 * absolute offsets into local coordinates via `originX`.
 *
 * Slots (`top` / `bottom` / `left` / `right`) are materialised from the
 * core's headless content; React components in slots are connected via
 * `slotComponents`.
 */
export function OmniGrid<T>({
    className,
    style,
    ariaLabel = "Data grid",
    height,
    sizingMode: sizingModeProp,
    slotComponents,
    cellTooltipRenderer,
    cellTooltipClassName,
    scale,
    borderRadius,
    controlRenderers,
    onCellEditCommit,
    ...options
}: GridProps<T>) {
    const { grid, state, viewportData } = useGrid({ ...options, scale });
    const columnTooltipOptions = useMemo(() => {
        const result: Map<string, CellTooltipOptions> = new Map();
        for (const column of flattenColumns(state.columns)) {
            const columnWithTooltip: ReactColumnLeafDef<T> = column as ReactColumnLeafDef<T>;
            if (
                columnWithTooltip.cellTooltipRenderer !== undefined ||
                columnWithTooltip.cellTooltipClassName !== undefined
            ) {
                result.set(column.id, {
                    renderer: columnWithTooltip.cellTooltipRenderer,
                    className: columnWithTooltip.cellTooltipClassName,
                });
            }
        }
        return result;
    }, [state.columns]);

    const viewportRef = useRef<HTMLDivElement>(null);
    const horizontalViewportRef = useRef<HTMLDivElement>(null);
    const layoutRef = useRef<HTMLDivElement>(null);
    const rootElementRef = useRef<HTMLDivElement>(null);
    const setRootElement = useContext(OmnigridPortalContext).setRootElement;
    const handleRootRef = useCallback(
        (element: HTMLDivElement | null): void => {
            rootElementRef.current = element;
            setRootElement(element);
        },
        [setRootElement],
    );
    /** Visible row container; the full vertical scroll range lives in verticalContentRef. */
    const contentRef = useRef<HTMLDivElement>(null);
    const verticalContentRef = useRef<HTMLDivElement>(null);
    const rowsLayerRef = useRef<HTMLDivElement>(null);
    const pinnedLeftRowsLayerRef = useRef<HTMLDivElement>(null);
    const pinnedRightRowsLayerRef = useRef<HTMLDivElement>(null);
    /** Space taken by the viewport's native scrollbars; body slots stay clear of it. */
    const [scrollbarInsets, setScrollbarInsets] = useState<{ right: number; bottom: number }>({ right: 0, bottom: 0 });
    const scrollFrameRef = useRef<{ id: number; top: number; left: number }>({
        id: 0,
        top: 0,
        left: 0,
    });
    const scrollSampleRef: { current: ScrollSample } = useRef<ScrollSample>({
        top: 0,
        left: 0,
        time: 0,
        velocity: 0,
    });
    const touchScrollStartRef = useRef<{
        clientX: number;
        clientY: number;
        scrollTop: number;
    } | null>(null);
    /** Timestamp of the last scroll event, used to defer row-height anchoring until idle. */
    const lastScrollTimeRef = useRef<number>(0);
    /** Anchoring correction accumulated while the user is scrolling. */
    const pendingAnchorRef = useRef<number>(0);
    /** Timer that applies the accumulated anchoring correction after the scroll settles. */
    const anchorTimerRef = useRef<number | null>(null);
    /** Number of row heights measured since the last geometry flush. */
    const pendingHeightCountRef = useRef<number>(0);
    /** Anchoring correction of the row heights measured since the last flush. */
    const pendingHeightCorrectionRef = useRef<number>(0);
    /** rAF handle of the scheduled row-height flush. */
    const heightFlushRef = useRef<number | null>(null);
    /** Latest `syncPool` — read imperatively from `measureViewport`/ResizeObserver so the callback stays stable. */
    const syncPoolRef = useRef<((synchronousColumnWindow?: boolean) => void) | null>(null);
    const optionsRef = useRef<GridProps<T>>(options);
    const columnGeometryKeyRef = useRef("");
    /** Content size the scrollbar insets were measured for. */
    const contentSizeKeyRef = useRef("");
    const slotComponentsRef = useRef<SlotRendererRegistry<T>>({});
    const controlRenderersRef = useRef<Partial<ControlRenderers>>({});

    const layersRef = useRef<{ central: RowLayerState<T>; left: RowLayerState<T>; right: RowLayerState<T> } | null>(
        null,
    );
    if (!layersRef.current) {
        layersRef.current = {
            central: createRowLayerState<T>(),
            left: createRowLayerState<T>(),
            right: createRowLayerState<T>(),
        };
    }
    const layers = layersRef.current;

    const layerContextRef = useRef<{ bridge: ContentBridge<T> } | null>(null);

    // This counter triggers a targeted React re-render of the header when
    // horizontal column geometry changes. Row DOM nodes remain managed by the
    // DomPool and are never touched by React's reconciliation.
    const [, setColumnWindowVersion] = useState(0);
    /** Set to `true` once the viewport dimensions have been measured against
     *  the real DOM element. Before that the grid content is hidden so the
     *  user never sees flex columns collapsed to minWidth at width === 0. */
    const [isViewportMeasured, setIsViewportMeasured] = useState(false);
    const [fillHeight, setFillHeight] = useState<number | null>(null);

    optionsRef.current = options;
    slotComponentsRef.current = slotComponents ?? {};
    controlRenderersRef.current = controlRenderers ?? {};

    // Memoized render context for header cells, group cells, and slot content.
    // `state` has a stable reference (from useSyncExternalStore) when the grid
    // state hasn't changed, so this object is reused across renders instead of
    // re-allocated on every render cycle.
    const renderContext = useMemo<SlotRenderContext<T>>(() => ({ api: grid, state, slot: undefined }), [grid, state]);
    const buildRenderContext = useCallback(() => renderContext, [renderContext]);

    const onGridReadyRef = useRef(options.onGridReady);
    onGridReadyRef.current = options.onGridReady;
    useEffect(() => {
        onGridReadyRef.current?.(grid);
    }, [grid]);
    const onCellEditCommitRef = useRef(onCellEditCommit);
    onCellEditCommitRef.current = onCellEditCommit;
    useEffect(() => {
        return grid.on("cellEditCommit", (event) => onCellEditCommitRef.current?.(event));
    }, [grid]);

    // Row class rules are resolved when pooled rows rebind (grid revision
    // change), not on every React render. When the `rowClassRules` prop
    // reference changes, bump the revision so every visible row re-evaluates
    // its predicates in a single batch. `rowClassRules` must be referentially
    // stable between renders unless its dependencies actually changed
    // (memoize with `useMemo`); otherwise this effect re-fires every render.
    const prevRowClassRulesRef = useRef<RowClassRules<T> | undefined>(undefined);
    useEffect(() => {
        const next = options.rowClassRules;
        if (next !== prevRowClassRulesRef.current) {
            prevRowClassRulesRef.current = next;
            grid.refresh();
        }
    }, [grid, options.rowClassRules]);

    // When the host does NOT pass an explicit `scale` prop, fall back to the
    // `--omnigrid-scale` CSS variable on the root element. This makes
    // CSS-variable-driven theming (e.g. a global theme or ThemeExport output)
    // affect JS-side layout calculations — column widths, row heights — not
    // just visual styling. Without this, changing `--omnigrid-scale` via CSS
    // scales fonts/paddings but leaves column widths at their unscaled values,
    // clipping e.g. the selection checkbox column.
    useEffect(() => {
        if (grid.isDestroyed() || scale !== undefined) return;
        const root = rootElementRef.current;
        if (!root) return;
        const computed = getComputedStyle(root).getPropertyValue("--omnigrid-scale").trim();
        if (!computed) return;
        const parsed: number = parseFloat(computed);
        if (!Number.isFinite(parsed) || parsed <= 0) return;
        grid.setMetrics({ scale: parsed });
        // Propagate the resolved scale to selection plugins so the selection
        // column width (default 40px) scales proportionally too.
        const selectionWidth: number = Math.round(40 * parsed);
        for (const plugin of options.plugins ?? []) {
            if ((plugin as { name?: string }).name === "@omnigrid/selection-plugin") {
                (
                    plugin as { updateOptions?: (opts: Partial<{ selectionColumnWidth: number }>) => void }
                ).updateOptions?.({
                    selectionColumnWidth: selectionWidth,
                });
            }
        }
    }, [grid, scale, options.plugins]);

    const sizingMode = sizingModeProp ?? (height !== undefined ? "fixed" : "fill");
    if (sizingMode === "fixed" && height === undefined) {
        throw new Error('OmniGrid requires the "height" prop when sizingMode is "fixed".');
    }
    const autoHeight = sizingMode === "auto";
    const styleHeight = style?.height;
    const gridStyle: CSSProperties = { ...style };
    delete gridStyle.height;
    const layoutHeight: CSSProperties["height"] =
        sizingMode === "fixed" ? height : sizingMode === "fill" ? (styleHeight ?? "100%") : undefined;
    useLayoutEffect(() => {
        if (sizingMode !== "fill" || styleHeight !== undefined) return;
        const root: HTMLDivElement | null = rootElementRef.current;
        const parent: HTMLElement | null = root?.parentElement ?? null;
        if (!parent) return;

        const setParentHeight = (height: number): void => {
            const nextHeight: number = height > 0 ? height : FILL_ZERO_HEIGHT_FALLBACK;
            setFillHeight((current: number | null) => (current === nextHeight ? current : nextHeight));
        };
        const parentStyles: CSSStyleDeclaration = getComputedStyle(parent);
        const paddingTop: number = Number.parseFloat(parentStyles.paddingTop) || 0;
        const paddingBottom: number = Number.parseFloat(parentStyles.paddingBottom) || 0;
        const parentMinHeight: number = Number.parseFloat(parentStyles.minHeight) || 0;
        const parentContentHeight: number = Math.max(0, parent.clientHeight - paddingTop - paddingBottom);
        const layout: HTMLDivElement | null = layoutRef.current;
        const flexContainer: HTMLElement | null = parent.parentElement;
        const flexContainerStyles: CSSStyleDeclaration | null = flexContainer ? getComputedStyle(flexContainer) : null;
        const parentHasBoundedFlexHeight: boolean =
            flexContainer !== null &&
            flexContainerStyles !== null &&
            hasBoundedFlexHeight(
                Number.parseFloat(parentStyles.flexGrow) || 0,
                flexContainerStyles.display,
                flexContainerStyles.flexDirection,
                hasExplicitFillParentHeight(flexContainer),
                Number.parseFloat(flexContainerStyles.minHeight) || 0,
                parentStyles.alignSelf,
                flexContainerStyles.alignItems,
            );
        const parentHasDefinedHeight: boolean = hasExplicitFillParentHeight(parent) || parentHasBoundedFlexHeight;
        const hasParentHeight: boolean =
            parentHasDefinedHeight && ((layout?.clientHeight ?? 0) > 0 || parentMinHeight > 0);
        setParentHeight(hasParentHeight ? parentContentHeight : 0);

        const observer: ResizeObserver = new ResizeObserver((entries: ResizeObserverEntry[]) => {
            const parentEntry: ResizeObserverEntry | undefined = entries.find(
                (entry: ResizeObserverEntry) => entry.target === parent,
            );
            if (!parentEntry) return;

            const observedParentStyles: CSSStyleDeclaration = getComputedStyle(parent);
            const observedParentMinHeight: number = Number.parseFloat(observedParentStyles.minHeight) || 0;
            const observedParentHeight: number = parentEntry.contentRect.height;
            const hasBoundedParentHeight: boolean = hasBoundedFillParentHeight(
                parentHasDefinedHeight,
                parent.style.height,
                observedParentMinHeight,
                observedParentHeight,
            );
            setParentHeight(hasBoundedParentHeight ? observedParentHeight : 0);
        });
        observer.observe(parent, { box: "content-box" });
        return () => observer.disconnect();
    }, [sizingMode, styleHeight]);
    const rootStyle: CSSProperties = {
        display: "flex",
        flexDirection: "column",
        height: sizingMode === "fill" && styleHeight === undefined ? (fillHeight ?? layoutHeight) : layoutHeight,
        minHeight: 0,
        ...(scale !== undefined ? { "--omnigrid-scale": String(scale) } : {}),
        ...(borderRadius !== undefined ? { "--omnigrid-border-radius": `${borderRadius}px` } : {}),
    } as CSSProperties;
    const rowHeight = grid.getState().rowHeight;
    const headerRowHeight = state.headerRowHeight;

    // Column-group header stack: `headerRowCount` group rows (one per depth) above
    // the leaf header row. Without groups `headerRowCount` is 0 and `columnGroupDepth`
    // is empty, collapsing the header to a single row — identical to the flat case.
    const headerRowCount = viewportData.headerRowCount;
    const hasGroups = headerRowCount > 0;
    const headerHeight = (headerRowCount + 1) * headerRowHeight;
    const minHeightRows: number = options.minHeight ?? 3;
    const minViewportHeight: number = autoHeight ? headerHeight + minHeightRows * rowHeight : 0;

    /**
     * Keeps the spacer height and visible row-layer height in sync without
     * re-rendering the grid for every measured row.
     */
    const applyContentHeight = (totalHeight: number, viewportHeight: number): void => {
        const layerHeight: string = `${autoHeight ? totalHeight : Math.max(0, viewportHeight - headerHeight)}px`;
        for (const ref of [rowsLayerRef, pinnedLeftRowsLayerRef, pinnedRightRowsLayerRef]) {
            const element: HTMLDivElement | null = ref.current;
            if (element && element.style.height !== layerHeight) element.style.height = layerHeight;
        }
        const content: HTMLDivElement | null = contentRef.current;
        if (content && content.style.height !== layerHeight) content.style.height = layerHeight;
        const verticalContent: HTMLDivElement | null = verticalContentRef.current;
        const verticalContentHeight: string = `${totalHeight}px`;
        if (verticalContent && verticalContent.style.height !== verticalContentHeight) {
            verticalContent.style.height = verticalContentHeight;
        }
        if (autoHeight) {
            // Auto-height grids grow with their content. React renders the
            // height from the state, which is only updated on a re-render —
            // the measured heights do not trigger one — so the viewport height
            // is written here as well.
            const horizontalViewport: HTMLDivElement | null = horizontalViewportRef.current;
            const contentHeight: string = `${Math.min(Math.max(totalHeight + headerHeight, minViewportHeight), AUTO_HEIGHT_MAX)}px`;
            if (horizontalViewport && horizontalViewport.style.height !== contentHeight) {
                horizontalViewport.style.height = contentHeight;
            }
            const verticalViewport: HTMLDivElement | null = viewportRef.current;
            const scrollportHeight: string = `${Math.min(totalHeight, Math.max(0, AUTO_HEIGHT_MAX - headerHeight))}px`;
            if (verticalViewport && verticalViewport.style.height !== scrollportHeight) {
                verticalViewport.style.height = scrollportHeight;
            }
        }
    };

    /**
     * For each leaf column, `columnGroupDepth` maps its flat visible index to the
     * deepest group depth that covers it.
     *
     * A leaf column whose deepest covering group sits at depth `d` only has a
     * group cell in rows `0..d`. The gap rows `d+1 .. headerRowCount-1` (between
     * that covering group and the leaf row) have NO group cell for this column,
     * so the leaf header must extend upward by that many rows to fill the gap
     * — giving full-height borders and vertically-centered text across the
     * entire uncovered span.
     *
     * Columns covered by a group at the maximum depth need no extension: the
     * group cell already sits directly above the leaf row.
     */

    const measuredHeight = viewportData.totalHeight + headerHeight;
    const hasVerticalOverflow = !autoHeight && measuredHeight > state.viewport.height;
    const suppressRowHoverHighlight = options.suppressRowHoverHighlight ?? false;
    const suppressColumnBorders = options.suppressColumnBorders ?? false;
    const cellFlashRaw = options.cellFlash;
    const cellFlashDurationMs: number | false =
        cellFlashRaw === true ? 1000 : typeof cellFlashRaw === "number" && cellFlashRaw > 0 ? cellFlashRaw : false;
    const viewportStyle = {
        ...gridStyle,
        ...(cellFlashDurationMs !== false ? { "--omnigrid-flash-duration": `${cellFlashDurationMs}ms` } : {}),
    };
    const viewportClassName = [
        "omnigrid",
        className,
        suppressRowHoverHighlight ? "omnigrid-no-row-hover" : null,
        suppressColumnBorders ? "omnigrid-no-column-borders" : null,
    ]
        .filter(Boolean)
        .join(" ");
    const overlayState: OverlayState | undefined = state.overlay;
    const filterModelSnapshot: FilterModel = grid.getFilterModel();
    const isColumnFiltered = (column: ColumnLeafDef<T>): boolean => {
        const entry =
            filterModelSnapshot[column.id] ?? (column.field ? filterModelSnapshot[column.field as string] : undefined);
        return entry !== undefined && entry.conditions.some(isActiveCondition);
    };
    const overlayScope: OverlayScope | undefined = overlayState.type
        ? (overlayState.scope ?? (overlayState.type === "error" ? "full" : "bodyOnly"))
        : undefined;
    const verticalScrollbarWidth: number =
        hasVerticalOverflow && !overlayScope ? resolveVerticalScrollbarWidth(scrollbarInsets.right) : 0;
    const overlayBlocksHorizontalScroll: boolean = overlayState.type ? (overlayState.blockScroll ?? false) : false;
    const isFullOverlay: boolean = overlayScope === "full";

    /**
     * Bridge between the core's headless content and React: a factory for the
     * current render context (the registry is read live via the ref).
     */
    function buildBridge(): ContentBridge<T> {
        return {
            registry: slotComponentsRef.current,
            context: buildRenderContext,
            controlRenderers: controlRenderersRef.current,
        };
    }

    const columnPresentationCacheRef = useRef<
        Map<string, { revision: number; presentation: ResolvedColumnPresentation }>
    >(new Map());

    /**
     * Memoized per-row span layouts, keyed by row index within one viewport
     * commit. `getRowSpans` walks the full leaf group per visible row; the
     * cache keeps horizontal scroll at 60 FPS by reusing the layout while the
     * column set, offsets, and revision are unchanged. Cleared whenever the
     * column window or structural revision changes (see `syncPool`).
     */
    const spanCacheRef = useRef<{
        revision: number;
        columns: unknown;
        offsets: unknown;
        pinnedLeftColumns: unknown;
        pinnedLeftOffsets: unknown;
        pinnedRightColumns: unknown;
        pinnedRightOffsets: unknown;
        layouts: Map<
            number,
            { central: RowSpanLayout | null; left: RowSpanLayout | null; right: RowSpanLayout | null }
        >;
    }>({
        revision: -1,
        columns: null,
        offsets: null,
        pinnedLeftColumns: null,
        pinnedLeftOffsets: null,
        pinnedRightColumns: null,
        pinnedRightOffsets: null,
        layouts: new Map(),
    });

    const getCachedRowSpans = (
        viewport: ViewportData<T>,
        rowData: T,
        rowIndex: number,
    ): { central: RowSpanLayout | null; left: RowSpanLayout | null; right: RowSpanLayout | null } => {
        const revision: number = grid.getRevision();
        const cache = spanCacheRef.current;
        const sameWindow: boolean =
            cache.revision === revision &&
            cache.columns === viewport.leafColumns &&
            cache.offsets === viewport.columnOffsets &&
            cache.pinnedLeftColumns === viewport.pinnedLeftLeafColumns &&
            cache.pinnedLeftOffsets === viewport.pinnedLeftOffsets &&
            cache.pinnedRightColumns === viewport.pinnedRightLeafColumns &&
            cache.pinnedRightOffsets === viewport.pinnedRightOffsets;
        if (!sameWindow) {
            cache.revision = revision;
            cache.columns = viewport.leafColumns;
            cache.offsets = viewport.columnOffsets;
            cache.pinnedLeftColumns = viewport.pinnedLeftLeafColumns;
            cache.pinnedLeftOffsets = viewport.pinnedLeftOffsets;
            cache.pinnedRightColumns = viewport.pinnedRightLeafColumns;
            cache.pinnedRightOffsets = viewport.pinnedRightOffsets;
            cache.layouts.clear();
        }
        const cached = cache.layouts.get(rowIndex);
        if (cached) return cached;
        const resolve = (
            columns: ColumnLeafDef<T>[],
            offsets: { offset: number; size: number }[],
        ): RowSpanLayout | null => {
            if (columns.length === 0) return null;
            let hasSpan: boolean = false;
            for (let i: number = 0; i < columns.length; i += 1) {
                if (columns[i].colSpan !== undefined) {
                    hasSpan = true;
                    break;
                }
            }
            if (!hasSpan) return null;
            return grid.getRowSpans(rowData, rowIndex, columns, offsets);
        };
        const entry = {
            central: resolve(viewport.leafColumns, viewport.columnOffsets),
            left: resolve(viewport.pinnedLeftLeafColumns, viewport.pinnedLeftOffsets),
            right: resolve(viewport.pinnedRightLeafColumns, viewport.pinnedRightOffsets),
        };
        cache.layouts.set(rowIndex, entry);
        return entry;
    };

    /**
     * Slices a full-group span layout down to the windowed columns a layer
     * renders. The scrollable layer renders `columnRange` over `leafColumns`;
     * pinned layers render their whole group. Spans that start before the
     * window and cover into it surface as a leading origin whose `left`
     * already matches the starting column — no clipping. Returns `null`
     * when the row carries no spans so the pane takes the fast path.
     */
    const sliceSpanLayoutForLayer = (
        viewport: ViewportData<T>,
        layerColumns: PooledColumn<T>[],
        isCentral: boolean,
        layout: RowSpanLayout | null,
    ): RowSpanLayout | null => {
        if (!layout) return null;
        const start: number = isCentral ? viewport.columnRange.start : 0;
        const spans: CellSpan[] = [];
        const widths: number[] = [];
        const offsets: number[] = [];
        // Full-group span origins before the window that still cover into
        // it: surface the FIRST visible covered leaf as the rendered origin
        // with the REMAINING width (origin left + covered prefix clipped).
        for (let slot: number = 0; slot < layerColumns.length; slot += 1) {
            const globalIndex: number = start + slot;
            const cell: CellSpan | undefined = layout.spans[globalIndex];
            const leafOffset: number = layerColumns[slot]?.offset ?? 0;
            if (!cell) {
                spans.push({ span: 1, covered: false });
                widths.push(layerColumns[slot]?.width ?? 0);
                offsets.push(leafOffset);
                continue;
            }
            if (cell.covered) {
                // Find the origin: walk back while covered. When the origin
                // itself is before the window, the first visible covered leaf
                // becomes the rendered origin (width = remaining span width).
                let origin: number = globalIndex;
                while (origin > 0 && layout.spans[origin]?.covered) origin -= 1;
                const originCovered: boolean = layout.spans[origin]?.covered ?? true;
                if (!originCovered && origin < start) {
                    // Only the FIRST visible covered leaf renders; later ones
                    // stay covered (skipped) so the merged cell paints once.
                    if (slot > 0 && layout.spans[globalIndex - 1]?.covered && globalIndex - 1 >= start) {
                        spans.push({ span: 1, covered: true });
                        widths.push(0);
                        offsets.push(leafOffset);
                        continue;
                    }
                    const originSpan: number = layout.spans[origin]?.span ?? 1;
                    const originEnd: number = origin + originSpan;
                    // Visible remainder: from the window's left edge at this
                    // slot to the span end (clipped to rendered leaves).
                    let remaining: number = 0;
                    let visibleSpan: number = 0;
                    for (let k: number = slot; k < layerColumns.length; k += 1) {
                        const colIndex: number = start + k;
                        if (colIndex >= originEnd) break;
                        remaining += layerColumns[k]?.width ?? 0;
                        visibleSpan += 1;
                    }
                    spans.push({ span: Math.max(1, visibleSpan), covered: false });
                    widths.push(remaining);
                    offsets.push(leafOffset);
                    continue;
                }
                spans.push({ span: 1, covered: true });
                widths.push(0);
                offsets.push(leafOffset);
                continue;
            }
            // Origin inside the window: clip the width to the rendered
            // leaves so a span running past the right edge does not overlap
            // the pinned-right pane or overflow the scrollable layer.
            let clipped: number = 0;
            let visibleSpan: number = 0;
            for (let k: number = 0; k < cell.span && slot + k < layerColumns.length; k += 1) {
                clipped += layerColumns[slot + k]?.width ?? 0;
                visibleSpan += 1;
            }
            spans.push({ span: Math.max(1, visibleSpan), covered: false });
            widths.push(clipped);
            offsets.push(leafOffset);
        }
        return { spans, widths, offsets };
    };

    const getColumnPresentation = (column: ColumnLeafDef<T>): ResolvedColumnPresentation => {
        const revision: number = grid.getRevision();
        const cached = columnPresentationCacheRef.current.get(column.id);
        // Cache by revision only: processedDataCache is invalidated exactly when
        // revision changes, so a matching revision guarantees the same dataset
        // and the same column values. Checking `data === processedData` is
        // redundant and forces a full-data iteration on every call after a
        // structural change (e.g. sort) — exactly when we need the cache most.
        if (cached && cached.revision === revision) {
            return cached.presentation;
        }
        performance.mark(`omnigrid.columnPresentation.start:${column.id}`);
        const values: unknown[] = getColumnPresentationValues(column, () => grid.getProcessedData(), getCellValue);
        const params: ColumnStyleParams<T> = {
            column,
            values,
            api: grid,
            state: grid.getState(),
        };
        const presentation: ResolvedColumnPresentation = resolveColumnPresentation(column, params);
        columnPresentationCacheRef.current.set(column.id, { revision, presentation });
        performance.mark(`omnigrid.columnPresentation.end:${column.id}`);
        performance.measure(
            `OmniGrid getColumnPresentation ${column.id}`,
            `omnigrid.columnPresentation.start:${column.id}`,
            `omnigrid.columnPresentation.end:${column.id}`,
        );
        return presentation;
    };

    /** Whether a scroll event occurred recently enough that anchoring would fight user input. */
    function isScrollActive(): boolean {
        return performance.now() - lastScrollTimeRef.current < SCROLL_IDLE_WINDOW;
    }

    /**
     * Applies the anchoring corrections that were deferred while scrolling.
     *
     * A row ABOVE the viewport that changes its height shifts the content
     * below it. While the user drags the scrollbar that correction fights the
     * input (the scroll position jumps back and forth), so it is accumulated
     * instead of applied. As soon as the scroll settles the accumulated offset
     * is applied in one step — the anchored row stays where it was.
     */
    function flushPendingAnchor(): void {
        anchorTimerRef.current = null;
        const pending: number = pendingAnchorRef.current;
        if (pending === 0) return;
        if (isScrollActive()) {
            // The user started scrolling again — the correction stays pending.
            anchorTimerRef.current = window.setTimeout(flushPendingAnchor, SCROLL_IDLE_WINDOW);
            return;
        }
        pendingAnchorRef.current = 0;
        const element: HTMLDivElement | null = viewportRef.current;
        const current: number = element ? element.scrollTop : grid.getScrollPosition().scrollTop;
        grid.scrollTo({ scrollTop: Math.max(0, current + pending) });
    }

    /** Schedules the anchoring flush after scrolling has settled. */
    function scheduleAnchorFlush(): void {
        if (anchorTimerRef.current !== null) window.clearTimeout(anchorTimerRef.current);
        anchorTimerRef.current = window.setTimeout(flushPendingAnchor, SCROLL_IDLE_WINDOW);
    }

    /**
     * Applies the row heights measured during the current frame.
     *
     * The measured heights are pushed into the virtualizer as soon as they
     * arrive, but the DOM geometry is updated HERE — once per frame, after
     * every measurement of the frame has been read.
     *
     * Measuring a row reads the DOM (`scrollHeight`), which forces a layout.
     * A DOM write between two measurements invalidates that layout, so the
     * next measurement forces it again: 30 measured rows would then cost 30
     * full layouts of the grid (hundreds of milliseconds — the grid freezes
     * for a second when the scrollbar thumb is dragged). Batching the writes
     * keeps the cost at one layout per frame.
     */
    function flushPendingHeights(): void {
        heightFlushRef.current = null;
        const measured: number = pendingHeightCountRef.current;
        if (measured === 0) return;
        pendingHeightCountRef.current = 0;
        const scrolling: boolean = isScrollActive();
        const correction: number = pendingHeightCorrectionRef.current;
        pendingHeightCorrectionRef.current = 0;
        if (correction !== 0) {
            if (scrolling) {
                // The correction fights the user's input while they are
                // scrolling — it is applied once the scroll settles.
                pendingAnchorRef.current += correction;
                scheduleAnchorFlush();
            } else {
                const element: HTMLDivElement | null = viewportRef.current;
                const current: number = element ? element.scrollTop : grid.getScrollPosition().scrollTop;
                grid.scrollTo({ scrollTop: Math.max(0, current + correction) });
            }
        }
        // The measured heights changed the offsets of the rows below: push the
        // new geometry into the pools.
        syncPool(false);
    }

    /** Schedules the row-height flush for the next frame. */
    function scheduleHeightFlush(): void {
        if (heightFlushRef.current !== null) return;
        heightFlushRef.current = window.requestAnimationFrame(flushPendingHeights);
    }

    function getVisibleNavigationColumns(): ColumnLeafDef<T>[] {
        const viewportData: ViewportData<T> = grid.getViewportData();
        return [
            ...viewportData.pinnedLeftLeafColumns,
            ...viewportData.leafColumns,
            ...viewportData.pinnedRightLeafColumns,
        ];
    }

    function syncActiveCellPresentation(activeCell: ActiveCell | null): void {
        const root: HTMLDivElement | null = rootElementRef.current;
        if (!root) return;
        for (const cell of Array.from(root.querySelectorAll<HTMLElement>('[role="gridcell"][data-column-id]'))) {
            const rowElement: HTMLElement | null = cell.closest<HTMLElement>("[data-row-index]");
            const isActive: boolean =
                activeCell !== null &&
                Number(rowElement?.dataset.rowIndex) === activeCell.rowIndex &&
                cell.dataset.columnId === activeCell.columnId;
            cell.tabIndex = isActive ? 0 : -1;
            if (isActive) cell.setAttribute("data-active", "true");
            else cell.removeAttribute("data-active");
        }
    }

    function focusGridCell(rowIndex: number, columnId: string, edit: boolean, attempts: number = 0): void {
        const root: HTMLDivElement | null = rootElementRef.current;
        const cell: HTMLElement | undefined = root
            ? Array.from(root.querySelectorAll<HTMLElement>('[role="gridcell"][data-column-id]')).find((candidate) => {
                  const rowElement: HTMLElement | null = candidate.closest<HTMLElement>("[data-row-index]");
                  return rowElement?.dataset.rowIndex === String(rowIndex) && candidate.dataset.columnId === columnId;
              })
            : undefined;
        if (!cell) {
            if (attempts < 12) window.requestAnimationFrame(() => focusGridCell(rowIndex, columnId, edit, attempts + 1));
            else return;
            return;
        }
        cell.focus({ preventScroll: true });
        if (edit) {
            const row: ViewportData<T>["rows"][number] | undefined = grid.getViewportData().rows.find((item) => item.index === rowIndex);
            if (row?.type === "leaf" && grid.isCellEditable(row.id, columnId, rowIndex)) {
                grid.startEdit(row.id, columnId, rowIndex);
                window.requestAnimationFrame(() => cell.querySelector<HTMLElement>(".omnigrid-cell-editor-control")?.focus({ preventScroll: true }));
            }
        }
    }

    function moveGridCell(row: PooledRow<T>, column: ColumnLeafDef<T>, event: globalThis.KeyboardEvent): void {
        const editingCell: GridState<T>["editingCell"] = grid.getState().editingCell;
        const currentTarget: EventTarget | null = event.currentTarget;
        const isCellTarget: boolean = currentTarget instanceof HTMLElement && event.target === currentTarget;
        if (isCellTarget && editingCell === null && event.key === " ") {
            event.preventDefault();
            if (row.type !== "group") grid.rowClick({ ...getRowRenderParams(row), ctrlKey: event.ctrlKey || event.metaKey, shiftKey: event.shiftKey });
            return;
        }
        if (isCellTarget && editingCell === null && (event.key === "Enter" || event.key === "F2")) {
            if (row.type !== "group" && grid.isCellEditable(row.rowId, column.id, row.index)) {
                event.preventDefault();
                grid.startEdit(row.rowId, column.id, row.index);
                window.requestAnimationFrame(() =>
                    (currentTarget as HTMLElement).querySelector<HTMLElement>(".omnigrid-cell-editor-control")?.focus({ preventScroll: true }),
                );
            }
            return;
        }
        if (!isCellTarget && event.key !== "Tab") return;
        if (editingCell !== null && event.key !== "Tab") return;

        const columns: ColumnLeafDef<T>[] = getVisibleNavigationColumns();
        const columnIndex: number = columns.findIndex((item) => item.id === column.id);
        const target = getGridNavigationTarget({
            key: event.key,
            rowIndex: row.index,
            columnIndex,
            rowCount: grid.getRows().length,
            columnCount: columns.length,
            pageSize: Math.max(1, Math.floor((viewportRef.current?.clientHeight ?? row.height) / Math.max(1, row.height))),
            shiftKey: event.shiftKey,
            ctrlKey: event.ctrlKey,
            metaKey: event.metaKey,
        });
        if (!target || columnIndex < 0) return;
        if (editingCell && !grid.commitEdit()) {
            event.preventDefault();
            return;
        }
        event.preventDefault();
        const targetColumn: ColumnLeafDef<T> | undefined = columns[target.columnIndex];
        if (!targetColumn) return;
        grid.setActiveCell({ rowIndex: target.rowIndex, columnId: targetColumn.id });
        syncActiveCellPresentation({ rowIndex: target.rowIndex, columnId: targetColumn.id });

        const viewportData: ViewportData<T> = grid.getViewportData();
        const viewport: HTMLDivElement | null = viewportRef.current;
        const horizontalViewport: HTMLDivElement | null = horizontalViewportRef.current;
        let nextScrollTop: number = grid.getScrollPosition().scrollTop;
        let nextScrollLeft: number = grid.getScrollPosition().scrollLeft;
        const targetTop: number = grid.getRowTop(target.rowIndex);
        const targetHeight: number = grid.getRowHeight(target.rowIndex);
        if (viewport && targetTop < nextScrollTop) nextScrollTop = targetTop;
        else if (viewport && targetTop + targetHeight > nextScrollTop + viewport.clientHeight) {
            nextScrollTop = targetTop + targetHeight - viewport.clientHeight;
        }
        const centerColumnIndex: number = viewportData.leafColumns.findIndex((item) => item.id === targetColumn.id);
        if (centerColumnIndex >= 0 && horizontalViewport) {
            const geometry = viewportData.columnOffsets[centerColumnIndex];
            const leftPinnedWidth: number = viewportData.pinnedLeftOffsets.reduce((sum, item) => sum + item.size, 0);
            const rightPinnedWidth: number = viewportData.pinnedRightOffsets.reduce((sum, item) => sum + item.size, 0);
            const centerWidth: number = Math.max(0, horizontalViewport.clientWidth - leftPinnedWidth - rightPinnedWidth);
            if (geometry.offset < nextScrollLeft) nextScrollLeft = geometry.offset;
            else if (geometry.offset + geometry.size > nextScrollLeft + centerWidth) {
                nextScrollLeft = geometry.offset + geometry.size - centerWidth;
            }
        }
        grid.scrollTo({ scrollTop: nextScrollTop, scrollLeft: nextScrollLeft });
        window.requestAnimationFrame(() => focusGridCell(target.rowIndex, targetColumn.id, editingCell !== null));
    }

    /** Row panel callbacks: close over grid/options, never over DOM. */
    function buildRowCallbacks(bridgeArg: ContentBridge<T>): PooledRowCallbacks<T> {
        const current = () => optionsRef.current;
        return {
            rowHeight,
            onRowHeightChange: (rowIndex: number, height: number): void => {
                // The measured height goes into the virtualizer right away —
                // it does NOT touch the DOM, so the measurements of the
                // current frame stay readable without a forced layout in
                // between (see `flushPendingHeights`).
                //
                // `anchor: false` — the scroll anchoring correction is
                // collected and applied in one step by the flush: applying it
                // per measurement would move the scroll position several
                // times per frame and fight the user's input.
                //
                // `notify: false` — the row heights are geometry, not grid
                // state. A Store notification would re-render the whole grid
                // (header included) for every measured row; the geometry is
                // written to the DOM imperatively instead.
                const correction: number = grid.setRowHeight(rowIndex, height, { anchor: false, notify: false });
                if (correction !== 0) pendingHeightCorrectionRef.current += correction;
                pendingHeightCountRef.current += 1;
                scheduleHeightFlush();
            },
            renderCellContent: (info) => {
                const groupContent = renderGroupCellContent(info, bridgeArg, grid);
                if (groupContent !== undefined) {
                    return groupContent;
                }

                const rawData = (
                    info.data && typeof info.data === "object" && "data" in info.data
                        ? (info.data as { data: T }).data
                        : info.data
                ) as T;
                // When a leaf row is displayed as a collapsed single-child group,
                // show the grouping field's value in the group column instead of
                // the row's own field value.
                const collapsedGroupDisplay = getCollapsedGroupDisplay(
                    info.data,
                    info.column,
                    grid.getState().groupBy ?? [],
                    grid.getState().groupColumnMode ?? "single",
                );
                const value: unknown =
                    collapsedGroupDisplay !== undefined
                        ? collapsedGroupDisplay.value
                        : getCellValue(rawData, info.column);
                const editingCell: GridState<T>["editingCell"] = grid.getState().editingCell;
                if (editingCell?.rowId === info.rowId && editingCell.columnId === info.column.id) {
                    const editorHostRef = createRef<HTMLDivElement>();
                    const commitAndRestoreCellFocus = (): void => {
                        if (!grid.commitEdit()) return;
                        window.requestAnimationFrame(() => focusGridCell(info.rowIndex, info.column.id, false));
                    };
                    const descriptor = createCellEditorDescriptor(
                        info.column,
                        info.rowId,
                        editingCell,
                        (nextValue: unknown): void => {
                            grid.updateDraft(nextValue);
                        },
                        commitAndRestoreCellFocus,
                    );
                    return createElement(
                        "div",
                        {
                            ref: editorHostRef,
                            className: "omnigrid-cell-editor-host",
                            "aria-invalid": editingCell.error !== undefined ? true : undefined,
                            onKeyDown: (event: KeyboardEvent<HTMLDivElement>): void => {
                                if (event.key === "Escape") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    grid.cancelEdit();
                                } else if (event.key === "Enter" && descriptor.type === "checkbox") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    commitAndRestoreCellFocus();
                                }
                            },
                            onBlur: (event: FocusEvent<HTMLDivElement>): void => {
                                const target: EventTarget | null = event.relatedTarget;
                                if (
                                    target instanceof Node &&
                                    (event.currentTarget.contains(target) ||
                                        (target instanceof Element &&
                                            target.closest("[data-omnigrid-nested-popup], [data-omnigrid-filter-trigger]") !==
                                                null))
                                ) {
                                    return;
                                }
                                const editor: HTMLElement = event.currentTarget;
                                if (!grid.commitEdit()) {
                                    window.requestAnimationFrame(() => {
                                        editor.querySelector<HTMLElement>(".omnigrid-cell-editor-control")?.focus({
                                            preventScroll: true,
                                        });
                                    });
                                }
                            },
                        },
                        contentToReactNode(descriptor, bridgeArg),
                        editingCell.error !== undefined
                            ? createElement(CellValidationTooltip, {
                                  anchorRef: editorHostRef,
                                  message: editingCell.error,
                              })
                            : null,
                    );
                }
                const content: unknown = info.column.cellRenderer
                    ? info.column.cellRenderer({
                          value,
                          data: rawData,
                          column: info.column,
                          id: info.rowId,
                          index: info.rowIndex,
                      })
                    : info.column.valueFormatter
                      ? info.column.valueFormatter(value)
                      : String(value ?? "");
                const treeDataLeafIndent: number | undefined = getTreeDataLeafIndent(info.data, info.column, grid);
                if (treeDataLeafIndent !== undefined) {
                    return createElement(
                        "span",
                        {
                            className: "omnigrid-cell-truncated",
                            style: {
                                display: "block",
                                overflow: "hidden",
                                paddingLeft: treeDataLeafIndent,
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                            },
                        },
                        contentToReactNode(content, bridgeArg),
                    );
                }
                if (collapsedGroupDisplay && grid.getState().groupColumnMode === "single") {
                    return createElement(
                        "span",
                        {
                            className: "omnigrid-cell-truncated",
                            style: {
                                display: "block",
                                overflow: "hidden",
                                paddingLeft: collapsedGroupDisplay.level * 20,
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                            },
                        },
                        contentToReactNode(content, bridgeArg),
                    );
                }
                return content;
            },
            renderCellPlaceholder: (info) => {
                const groupPlaceholder = renderGroupCellPlaceholder(info, grid);
                if (groupPlaceholder !== undefined) {
                    return groupPlaceholder;
                }

                const rawData = (
                    info.data && typeof info.data === "object" && "data" in info.data
                        ? (info.data as { data: T }).data
                        : info.data
                ) as T;
                const collapsedGroupDisplay = getCollapsedGroupDisplay(
                    info.data,
                    info.column,
                    grid.getState().groupBy ?? [],
                    grid.getState().groupColumnMode ?? "single",
                );
                const value: unknown =
                    collapsedGroupDisplay !== undefined
                        ? collapsedGroupDisplay.value
                        : getCellValue(rawData, info.column);
                const treeDataLeafIndent: number | undefined = getTreeDataLeafIndent(info.data, info.column, grid);
                let placeholder: string | null;
                if (info.column.valueFormatter) {
                    placeholder = info.column.valueFormatter(value);
                } else {
                    const valueType: string = typeof value;
                    placeholder =
                        valueType === "string" || valueType === "number" || valueType === "boolean"
                            ? String(value)
                            : null;
                }
                if (placeholder !== null && treeDataLeafIndent !== undefined) {
                    return `${"\u00a0".repeat(Math.ceil(treeDataLeafIndent / 4))}${placeholder}`;
                }
                if (placeholder !== null) return placeholder;
                return null;
            },
            resolveRowClasses: (row) => {
                const isGroup = row.type === "group";
                const base = isGroup ? "omnigrid-row omnigrid-row-group" : "omnigrid-row";
                const rowParams: RowRenderParams<T> = getRowRenderParams(row);
                const currentOptions = current();
                const rowClass =
                    typeof currentOptions.rowClass === "function"
                        ? currentOptions.rowClass(rowParams)
                        : currentOptions.rowClass;
                const dynamicRowClass = currentOptions.getRowClass?.(rowParams);
                const ruleClasses = Object.entries(currentOptions.rowClassRules ?? {})
                    .filter(([, predicate]) => predicate(rowParams))
                    .map(([ruleClass]) => ruleClass);
                const pluginClasses = (currentOptions.plugins ?? [])
                    .map((plugin) => plugin.getRowClass?.(rowParams))
                    .filter((rowClass): rowClass is string => Boolean(rowClass));
                return [base, rowClass, ...ruleClasses, dynamicRowClass, ...pluginClasses].filter(Boolean).join(" ");
            },
            resolveRowStyle: (row) => {
                const rowParams: RowRenderParams<T> = getRowRenderParams(row);
                const currentOptions = current();
                const baseRowStyle: RowStyle = {
                    ...(currentOptions.rowStyle ?? {}),
                    ...(currentOptions.getRowStyle?.(rowParams) ?? {}),
                };
                return (currentOptions.plugins ?? []).reduce<RowStyle>(
                    (styleAcc, plugin) => ({ ...styleAcc, ...(plugin.getRowStyle?.(rowParams) ?? {}) }),
                    baseRowStyle,
                );
            },
            resolveCellClasses: (info) => {
                const flashedCells = grid.getState().flashedCells;
                const flashTimestamp =
                    info.column.cellFlash === false ? undefined : flashedCells.get(`${info.rowId}:${info.column.id}`);
                const isFlashed =
                    cellFlashDurationMs !== false &&
                    flashTimestamp !== undefined &&
                    Date.now() - flashTimestamp <= cellFlashDurationMs;
                const cellParams: CellRenderParams<T> = {
                    id: info.rowId,
                    index: info.rowIndex,
                    data: info.data,
                    column: info.column,
                    isFlashed,
                    flashTimestamp,
                };
                const columnPresentation: ResolvedColumnPresentation = getColumnPresentation(info.column);
                let classes = resolveCellClasses(info.column, cellParams, columnPresentation.classes);
                if (isFlashed) {
                    classes = classes ? `${classes} omnigrid-cell-flashed` : "omnigrid-cell-flashed";
                }
                return classes;
            },
            resolveCellFlashTimestamp: (info) =>
                info.column.cellFlash === false
                    ? undefined
                    : grid.getState().flashedCells.get(`${info.rowId}:${info.column.id}`),
            isCellEditable: (row, column) =>
                row.type !== "group" && grid.isCellEditable(row.rowId, column.id, row.index),
            isCellActive: (cellInfo) => {
                const activeCell: ActiveCell | null = grid.getState().activeCell;
                return activeCell?.rowIndex === cellInfo.rowIndex && activeCell.columnId === cellInfo.column.id;
            },
            getAriaRowIndex: (rowIndex) => grid.getViewportData().headerRowCount + rowIndex + 2,
            getAriaColumnIndex: (columnId) => getVisibleNavigationColumns().findIndex((column) => column.id === columnId) + 1,
            onCellFocus: (row, column) => {
                const activeCell: ActiveCell = { rowIndex: row.index, columnId: column.id };
                grid.setActiveCell(activeCell);
                syncActiveCellPresentation(activeCell);
            },
            onCellKeyDown: (row, column, event) => moveGridCell(row, column, event),
            resolveCellStyle: (info) => {
                const flashedCells = grid.getState().flashedCells;
                const flashTimestamp =
                    info.column.cellFlash === false ? undefined : flashedCells.get(`${info.rowId}:${info.column.id}`);
                const isFlashed =
                    cellFlashDurationMs !== false &&
                    flashTimestamp !== undefined &&
                    Date.now() - flashTimestamp <= cellFlashDurationMs;
                const cellParams: CellRenderParams<T> = {
                    id: info.rowId,
                    index: info.rowIndex,
                    data: info.data,
                    column: info.column,
                    isFlashed,
                    flashTimestamp,
                };
                const columnPresentation: ResolvedColumnPresentation = getColumnPresentation(info.column);
                return resolveCellStyle(info.column, cellParams, columnPresentation.style);
            },
            onRowClick: (row, modifiers) => {
                if (row.type === "group") {
                    if (row.group?.totalKind) return;
                    if (row.group && typeof (grid as any).toggleGroup === "function") {
                        (grid as any).toggleGroup(row.group.id);
                    }
                    return;
                }
                grid.rowClick({
                    ...getRowRenderParams(row),
                    ctrlKey: modifiers.ctrlKey,
                    shiftKey: modifiers.shiftKey,
                });
            },
            onRowHover: (row, hovered) => {
                const rowElements = document.querySelectorAll<HTMLElement>(`[data-row-index="${row.index}"]`);
                rowElements?.forEach((element) => element.classList.toggle("omnigrid-row-hover", hovered));
                grid.rowHover({ ...getRowRenderParams(row), hovered });
            },
            onCellClick: (row, column, modifiers) => {
                const activeCell: ActiveCell = { rowIndex: row.index, columnId: column.id };
                grid.setActiveCell(activeCell);
                syncActiveCellPresentation(activeCell);
                if (column.stopRowClick) return;
                if (row.type === "group") {
                    if (row.group?.totalKind) return;
                    if (row.group && typeof (grid as any).toggleGroup === "function") {
                        (grid as any).toggleGroup(row.group.id);
                    }
                    return;
                }
                grid.rowClick({
                    ...getRowRenderParams(row),
                    ctrlKey: modifiers.ctrlKey,
                    shiftKey: modifiers.shiftKey,
                });
            },
            onCellDoubleClick: (row, column) => {
                if (row.type !== "group") {
                    grid.startEdit(row.rowId, column.id, row.index);
                    syncActiveCellPresentation(grid.getState().activeCell);
                }
            },
            createRoot: (container) => createCellRoot(container),
        };
    }

    /** Lazily creates the bridge (shared by all layers) on first use. */
    const ensureLayerContext = (): ContentBridge<T> => {
        if (!layerContextRef.current) layerContextRef.current = { bridge: buildBridge() };
        return layerContextRef.current.bridge;
    };

    const getPinnedRowWidth = (layer: RowLayerState<T>): number =>
        layer.columns.reduce<number>(
            (width, column) => Math.max(width, column.offset + column.width - layer.originX),
            layer.rowWidth,
        );

    /**
     * Creates the DOM pool for a layer once its rows-layer element is available
     * (post-mount). Bindings translate the layer's column group into local
     * coordinates using the layer's `originX`.
     */
    const ensureLayerPool = (
        layer: RowLayerState<T>,
        rowsLayer: HTMLDivElement | null,
        bridge: ContentBridge<T>,
    ): void => {
        if (layer.pool || !rowsLayer) return;
        const { paneMap, panes } = layer;
        layer.pool = new DomPool<T>({
            rowHeight,
            getRowId: (row, index) => poolGetRowId(grid, row, index),
            bindings: {
                createRow: () => {
                    const element = document.createElement("div");
                    rowsLayer.appendChild(element);
                    const pane = new PooledRowPane<T>(element, buildRowCallbacks(bridge), bridge);
                    paneMap.set(element, pane);
                    panes.push(pane);
                    return element;
                },
                bindRow: (host, row) => {
                    const pane = paneMap.get(host);
                    if (!pane) return;
                    // Per-row span layout over the FULL leaf group: merged
                    // widths come from the span origin's summed geometry and
                    // covered leaves are skipped — no clipping or overlap when
                    // a span crosses the virtual window boundary.
                    const viewport = layer.viewport;
                    if (!viewport) return;
                    const spans = getCachedRowSpans(viewport, row.data, row.index);
                    const paneRow: PooledRow<T> = isGroupRowNode<T>(row.data)
                        ? { ...row, type: "group", group: row.data }
                        : { ...row, type: "leaf" };
                    const isLeft: boolean = layer === layers.left;
                    const isRight: boolean = layer === layers.right;
                    const layout = spans ? (isLeft ? spans.left : isRight ? spans.right : spans.central) : null;
                    // Slice the full-group layout down to the windowed columns
                    // this layer renders: `columnRange` addresses `leafColumns`
                    // (scrollable) while pinned layers render their full group.
                    const sliced = sliceSpanLayoutForLayer(viewport, layer.columns, !isLeft && !isRight, layout);
                    pane.bind(paneRow, layer.columns, layer.originX, sliced);
                    const previousOffsetY = layer.animationPositions?.get(row.rowId);
                    if (previousOffsetY !== undefined) pane.animateFrom(previousOffsetY);
                },
                resizeRow: (host, height) => {
                    const pane = paneMap.get(host);
                    if (pane) pane.resize(height);
                },
                updateRowIndex: (host, rowIndex) => {
                    const pane = paneMap.get(host);
                    if (pane) pane.setRowIndex(rowIndex);
                },
                transformRow: (host, offsetY) => {
                    const pane = paneMap.get(host);
                    if (pane) pane.setOffsetY(offsetY - layer.scrollTop);
                },
                recycleRow: (host) => {
                    const pane = paneMap.get(host);
                    if (pane) pane.recycle();
                },
            },
        });
    };

    /**
     * Synchronises a single column-group layer with the grid: lazily creates its
     * DomPool, invalidates on structural changes, then pushes the current row
     * range and per-row width.
     *
     * Receives the pre-computed `viewportData` from `syncPool` to avoid redundant
     * getViewportData() calls — each layer no longer recomputes column geometry.
     */
    const syncRowLayer = (
        layer: RowLayerState<T>,
        viewportData: ViewportData<T>,
        rowsLayerRef: React.MutableRefObject<HTMLDivElement | null>,
    ): void => {
        const bridge = ensureLayerContext();
        ensureLayerPool(layer, rowsLayerRef.current, bridge);
        const pool = layer.pool;
        if (!pool || grid.isDestroyed()) return;

        const state = grid.getState();
        const processed = getPoolData(grid);
        const gridRevision: number = grid.getRevision();

        const processedChanged: boolean = layer.processed !== processed;
        const changed = layer.revision !== gridRevision || processedChanged;
        const shouldAnimate: boolean = Boolean(options.animateRows && layer.processed !== null && processedChanged);
        const animationPositions: Map<RowId, number> | null = shouldAnimate
            ? new Map(
                  layer.panes.flatMap((pane) => {
                      const row = pane.getRow();
                      return row && row.index >= 0 && !row.group?.totalKind ? [[row.rowId, pane.getOffsetY()] as const] : [];
                  }),
              )
            : null;
        if (changed) {
            layer.revision = gridRevision;
            layer.processed = processed;
            pool.invalidate();
        }

        // Cached for the row binds below — the viewport data of THIS sync.
        layer.viewport = viewportData;
        layer.animationPositions = animationPositions;

        pool.update({
            data: processed as T[],
            rowRange: viewportData.rowRange,
            rowHeight: state.rowHeight,
            rowOffsets: viewportData.rowOffsets,
            rowHeights: viewportData.rowHeights,
            visibleRowRange: viewportData.visibleRowRange,
            rowWidth: layer.rowWidth,
        });
        const pinnedRowWidth: number = getPinnedRowWidth(layer);
        const activePinnedIds: Set<string> = new Set<string>();
        for (const pinned of viewportData.pinnedBottomRows) {
            const rowId: string = pinned.row.id;
            activePinnedIds.add(rowId);
            let entry = layer.pinnedPanes.get(rowId);
            if (!entry) {
                const element: HTMLDivElement = document.createElement("div");
                rowsLayerRef.current?.appendChild(element);
                const pane: PooledRowPane<T> = new PooledRowPane<T>(element, buildRowCallbacks(bridge), bridge);
                element.style.zIndex = "6";
                element.dataset.omnigridPinnedBottomRow = rowId;
                layer.paneMap.set(element, pane);
                layer.panes.push(pane);
                entry = { element, pane, row: null };
                layer.pinnedPanes.set(rowId, entry);
            }
            entry.element.style.display = "";
            if (entry.row !== pinned.row) {
                const pooledRow: PooledRow<T> = {
                    index: pinned.rowIndex ?? -1,
                    rowId: pinned.row.id,
                    data: pinned.row as unknown as T,
                    type: "group",
                    group: pinned.row,
                    offsetY: pinned.offset,
                    height: state.rowHeight,
                    width: pinnedRowWidth,
                };
                entry.pane.bind(pooledRow, layer.columns, layer.originX, null);
                entry.row = pinned.row;
            }
            entry.pane.setOffsetY(pinned.offset);
        }
        for (const [rowKind, entry] of layer.pinnedPanes) {
            if (!activePinnedIds.has(rowKind)) entry.element.style.display = "none";
        }
        if (layer.pinnedRowsRevision !== gridRevision) {
            const activePinnedElements: Set<HTMLDivElement> = new Set<HTMLDivElement>(
                Array.from(layer.pinnedPanes.entries())
                    .filter(([rowId]) => activePinnedIds.has(rowId))
                    .map(([, entry]) => entry.element),
            );
            for (const element of rowsLayerRef.current?.querySelectorAll<HTMLDivElement>("[data-omnigrid-pinned-bottom-row]") ?? []) {
                if (!activePinnedElements.has(element)) element.style.display = "none";
            }
            layer.pinnedRowsRevision = gridRevision;
        }
        // A pooled row's bound offset predates measurements of preceding rows.
        for (const host of pool.getHosts()) {
            const pane = layer.paneMap.get(host);
            const hostElement: HTMLDivElement = host as HTMLDivElement;
            const rowIndexValue: string | undefined = hostElement.dataset.rowIndex;
            if (!pane || rowIndexValue === undefined) continue;
            const rowIndex: number = Number(rowIndexValue);
            const rangeIndex: number = rowIndex - viewportData.rowRange.start;
            const rowOffset: number | undefined = viewportData.rows[rangeIndex]?.offset;
            if (rowOffset === undefined) continue;
            const offsetY: number = rowOffset - layer.scrollTop;
            if (pane.getOffsetY() !== offsetY) pane.setOffsetY(offsetY);
        }
        layer.animationPositions = null;
    };

    /**
     * Synchronises the DomPools with the grid. Idempotent — called both from
     * React effects (structural changes) and directly from the scroll rAF
     * handler (imperative, no React re-render).
     *
     * @param synchronousColumnWindow — when `true`, the rAF-driven scroll path
     *   triggers a `flushSync` for the column window header update so headers
     *   stay in step with the imperatively repositioned cells before paint.
     */
    const syncPool = (synchronousColumnWindow = false): void => {
        const state = grid.getState();
        const currentViewportData = grid.getViewportData();

        // The scrollable content height follows the measured row heights.
        // It is written imperatively: a Store notification per measured row
        // would re-render the whole grid, and the grid would then lag behind
        // the native scroll position (the user sees the previous rows).
        applyContentHeight(currentViewportData.totalHeight, state.viewport.height);

        const pinnedLeftWidth = currentViewportData.pinnedLeftColumns.reduce((sum, item) => sum + item.width, 0);
        const pinnedRightWidth = currentViewportData.pinnedRightColumns.reduce((sum, item) => sum + item.width, 0);
        const scrollableWidth = Math.max(0, currentViewportData.totalWidth - pinnedLeftWidth - pinnedRightWidth);
        const scrollTop: number = grid.getScrollPosition().scrollTop;

        // Configure each layer: which columns it renders, the table-space origin
        // of its coordinate system (subtracted from core offsets), and the pixel
        // width of its row hosts.
        layers.left.columns = currentViewportData.pinnedLeftColumns;
        layers.left.originX = 0;
        layers.left.rowWidth = pinnedLeftWidth;
        layers.left.scrollTop = scrollTop;

        layers.central.columns = currentViewportData.columns;
        layers.central.originX = pinnedLeftWidth;
        layers.central.rowWidth = Math.max(scrollableWidth, state.viewport.width - pinnedLeftWidth - pinnedRightWidth);
        layers.central.scrollTop = scrollTop;

        layers.right.columns = currentViewportData.pinnedRightColumns;
        layers.right.originX = pinnedLeftWidth + scrollableWidth;
        layers.right.rowWidth = pinnedRightWidth;
        layers.right.scrollTop = scrollTop;

        // Cell content rendering (root.render) is async under React concurrent
        // mode — without flushSync, rows are repositioned but their cell content
        // stays stale for one frame. Wrap only the DOM binding in flushSync so
        // cell roots commit before paint.
        const bindLayers = (): void => {
            syncRowLayer(layers.left, currentViewportData, pinnedLeftRowsLayerRef);
            syncRowLayer(layers.central, currentViewportData, rowsLayerRef);
            syncRowLayer(layers.right, currentViewportData, pinnedRightRowsLayerRef);
        };

        if (synchronousColumnWindow) {
            flushSync(bindLayers);
        } else {
            bindLayers();
        }

        // Column geometry can change without changing the visible window, such
        // as during a resize. Update every pane imperatively so row content is
        // not rebound on each pointer frame.
        const getLayerGeometryKey = (layer: RowLayerState<T>, includeWindow: boolean): string =>
            JSON.stringify([
                includeWindow ? currentViewportData.columnRange : null,
                includeWindow ? state.viewport.width : null,
                layer.originX,
                layer.rowWidth,
                layer.columns.map((item) => [item.column.id, item.offset, item.width]),
            ]);
        const leftGeometryKey: string = getLayerGeometryKey(layers.left, false);
        const centralGeometryKey: string = getLayerGeometryKey(layers.central, true);
        const rightGeometryKey: string = getLayerGeometryKey(layers.right, false);
        const columnGeometryKey: string = JSON.stringify([leftGeometryKey, centralGeometryKey, rightGeometryKey]);
        if (columnGeometryKey !== columnGeometryKeyRef.current) {
            columnGeometryKeyRef.current = columnGeometryKey;
            const updateColumnWindow = (): void => {
                const updateLayerColumns = (layer: RowLayerState<T>, geometryKey: string, isCentral: boolean): void => {
                    if (layer.windowKey === geometryKey) return;
                    layer.windowKey = geometryKey;
                    const isLeft: boolean = layer === layers.left;
                    const isRight: boolean = layer === layers.right;
                    for (const pane of layer.panes) {
                        const paneRow = pane.getRow();
                        if (!paneRow) {
                            pane.updateColumns(layer.columns, layer.originX, null, layer.rowWidth);
                            continue;
                        }
                        const paneRowWidth: number = paneRow.group?.totalKind ? getPinnedRowWidth(layer) : layer.rowWidth;
                        const spans = paneRow.group?.totalKind ? null : getCachedRowSpans(currentViewportData, paneRow.data, paneRow.index);
                        const layout = spans ? (isLeft ? spans.left : isRight ? spans.right : spans.central) : null;
                        pane.updateColumns(
                            layer.columns,
                            layer.originX,
                            sliceSpanLayoutForLayer(currentViewportData, layer.columns, isCentral, layout),
                            paneRowWidth,
                        );
                    }
                };
                updateLayerColumns(layers.left, leftGeometryKey, false);
                updateLayerColumns(layers.central, centralGeometryKey, true);
                updateLayerColumns(layers.right, rightGeometryKey, false);
                setColumnWindowVersion((v) => v + 1);
            };
            if (synchronousColumnWindow) {
                // Keep React-rendered cell content and headers in step with the
                // imperative cell repositioning before the browser paints.
                flushSync(updateColumnWindow);
            } else {
                updateColumnWindow();
            }
        }
    };
    syncPoolRef.current = syncPool;

    const syncScrollbarInsets = useCallback((): void => {
        const vertical: HTMLDivElement | null = viewportRef.current;
        const horizontal: HTMLDivElement | null = horizontalViewportRef.current;
        const right: number = vertical
            ? Math.max(0, vertical.offsetWidth - vertical.clientWidth - vertical.clientLeft * 2)
            : 0;
        const bottom: number = horizontal
            ? Math.max(0, horizontal.offsetHeight - horizontal.clientHeight - horizontal.clientTop * 2)
            : 0;
        setScrollbarInsets((previous) =>
            previous.right === right && previous.bottom === bottom ? previous : { right, bottom },
        );
    }, []);

    const measureViewport = useCallback(() => {
        const horizontal: HTMLDivElement | null = horizontalViewportRef.current;
        if (!horizontal) return;
        const vertical: HTMLDivElement | null = viewportRef.current;
        syncScrollbarInsets();
        const scrollbarWidth: number = vertical?.offsetWidth ?? 0;
        const width: number = horizontal.clientWidth - scrollbarWidth;
        const height: number = horizontal.clientHeight;
        if (width === 0 || height <= headerHeight) {
            // Layout may not be computed yet on the first paint. Retry on the
            // next frame, but do not reveal a zero-height row layer.
            window.requestAnimationFrame(() => {
                const current: HTMLDivElement | null = horizontalViewportRef.current;
                if (!current || current.clientWidth === 0 || current.clientHeight <= headerHeight) return;
                measureViewport();
            });
            return;
        }
        grid.setViewport({
            width,
            height,
        });
        syncPoolRef.current?.(false);
        setIsViewportMeasured(true);
    }, [grid, headerHeight, syncScrollbarInsets, setIsViewportMeasured]);

    useEffect(() => {
        const horizontal: HTMLDivElement | null = horizontalViewportRef.current;
        const vertical: HTMLDivElement | null = viewportRef.current;
        if (!horizontal || !vertical) return;

        const observer = new ResizeObserver(() => {
            const currentHorizontal: HTMLDivElement | null = horizontalViewportRef.current;
            const currentVertical: HTMLDivElement | null = viewportRef.current;
            if (!currentHorizontal || !currentVertical) return;
            syncScrollbarInsets();
            const scrollbarWidth: number = currentVertical.offsetWidth;
            const width: number = currentHorizontal.clientWidth - scrollbarWidth;
            const height: number = currentHorizontal.clientHeight;
            if (width === 0 || height <= headerHeight) return;
            grid.setViewport({ width, height });
            syncPoolRef.current?.(false);
            setIsViewportMeasured(true);
        });
        observer.observe(horizontal, { box: "content-box" });
        observer.observe(vertical, { box: "content-box" });
        measureViewport();
        return () => observer.disconnect();
    }, [grid, measureViewport, syncScrollbarInsets, setIsViewportMeasured]);

    // Scrollbars can appear or disappear when the CONTENT size changes (the
    // rows are measured, a column is resized). Measuring the insets after
    // EVERY render forces a synchronous layout of the whole page — during a
    // fast scroll that alone blows the frame budget, and the grid then lags
    // behind the native scroll (the user sees the previous rows).
    const contentSizeKey: string = `${viewportData.totalWidth}x${viewportData.totalHeight}`;
    useLayoutEffect(() => {
        if (contentSizeKeyRef.current === contentSizeKey) return;
        contentSizeKeyRef.current = contentSizeKey;
        syncScrollbarInsets();
    }, [contentSizeKey]);

    useLayoutEffect(() => {
        // Measure the viewport on mount so flex column widths are computed
        // against the real client width before the first paint. Without this
        // the header cells render with viewport.width === 0 (flex columns fall
        // back to minWidth) and only snap to the correct size after the
        // ResizeObserver-driven useEffect runs — a visible flash on first load.
        measureViewport();
    }, [autoHeight, hasVerticalOverflow, height, measureViewport, overlayScope, sizingMode, styleHeight]);

    useEffect(() => {
        const unsubscribe: () => void = grid.on("scrollTo", (position) => {
            const vertical: HTMLDivElement | null = viewportRef.current;
            const horizontal: HTMLDivElement | null = horizontalViewportRef.current;
            if (!vertical || !horizontal) return;
            vertical.scrollTop = position.scrollTop;
            horizontal.scrollLeft = position.scrollLeft;
        });
        return unsubscribe;
    }, [grid]);

    useEffect(() => {
        const horizontal: HTMLDivElement | null = horizontalViewportRef.current;
        if (!horizontal) return;

        const handleWheel = (event: WheelEvent): void => {
            const vertical: HTMLDivElement | null = viewportRef.current;
            if (!vertical || autoHeight || overlayScope) return;

            const scale: number =
                event.deltaMode === WheelEvent.DOM_DELTA_LINE
                    ? rowHeight
                    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
                      ? vertical.clientHeight
                      : 1;
            const deltaY: number = event.deltaY * scale;
            const nextScrollTop: number = Math.max(
                0,
                Math.min(vertical.scrollHeight - vertical.clientHeight, vertical.scrollTop + deltaY),
            );
            if (nextScrollTop === vertical.scrollTop) return;

            vertical.scrollTop = nextScrollTop;
            if (event.deltaX !== 0) horizontal.scrollLeft += event.deltaX * scale;
            event.preventDefault();
        };
        const handleTouchStart = (event: TouchEvent): void => {
            const vertical: HTMLDivElement | null = viewportRef.current;
            const touch: Touch | undefined = event.touches[0];
            if (!vertical || !touch) return;
            touchScrollStartRef.current = {
                clientX: touch.clientX,
                clientY: touch.clientY,
                scrollTop: vertical.scrollTop,
            };
        };
        const handleTouchMove = (event: TouchEvent): void => {
            const vertical: HTMLDivElement | null = viewportRef.current;
            const touch: Touch | undefined = event.touches[0];
            const start = touchScrollStartRef.current;
            if (!vertical || !touch || !start || autoHeight || overlayScope) return;
            const deltaY: number = start.clientY - touch.clientY;
            const deltaX: number = start.clientX - touch.clientX;
            if (Math.abs(deltaY) <= Math.abs(deltaX)) return;
            const nextScrollTop: number = Math.max(
                0,
                Math.min(vertical.scrollHeight - vertical.clientHeight, start.scrollTop + deltaY),
            );
            if (nextScrollTop === vertical.scrollTop) return;
            vertical.scrollTop = nextScrollTop;
            if (event.cancelable) event.preventDefault();
        };
        const clearTouchStart = (): void => {
            touchScrollStartRef.current = null;
        };

        horizontal.addEventListener("wheel", handleWheel, { passive: false });
        horizontal.addEventListener("touchstart", handleTouchStart, { passive: true });
        horizontal.addEventListener("touchmove", handleTouchMove, { passive: false });
        horizontal.addEventListener("touchend", clearTouchStart);
        horizontal.addEventListener("touchcancel", clearTouchStart);
        return () => {
            horizontal.removeEventListener("wheel", handleWheel);
            horizontal.removeEventListener("touchstart", handleTouchStart);
            horizontal.removeEventListener("touchmove", handleTouchMove);
            horizontal.removeEventListener("touchend", clearTouchStart);
            horizontal.removeEventListener("touchcancel", clearTouchStart);
        };
    }, [autoHeight, overlayScope, rowHeight]);
    useEffect(() => {
        const unsubscribe: () => void = grid.on("cellsRefresh", ({ columnIds }) => {
            const columnsToRefresh: Set<string> | undefined = columnIds ? new Set(columnIds) : undefined;
            for (const layer of [layers.left, layers.central, layers.right]) {
                for (const pane of layer.panes) pane.refreshCells(columnsToRefresh);
            }
            syncActiveCellPresentation(grid.getState().activeCell);
        });
        return unsubscribe;
    }, [grid, layers]);

    useEffect(
        () => () => {
            if (anchorTimerRef.current !== null) window.clearTimeout(anchorTimerRef.current);
            if (heightFlushRef.current !== null) window.cancelAnimationFrame(heightFlushRef.current);
        },
        [],
    );

    /**
     * Sync the DomPool after every structural re-render.
     *
     * Depends on `state` (from useSyncExternalStore) — the Store only notifies
     * on structural changes (data / columns / dimensions / overlay), NOT on
     * scroll-only updates or column-window version changes. This prevents the
     * effect from running on horizontal-scroll re-renders, where syncPool(true)
     * in the rAF already handled the DomPool sync and a redundant invalidate()
     * here would force-rebind every visible row for no reason.
     *
     * The pools are invalidated only when the grid's STRUCTURAL revision
     * changed. Row-height updates (variable-height mode) also notify the
     * Store, but they are pure geometry changes: re-binding every visible row
     * for them would re-render every cell and re-trigger the row measurement
     * — a feedback loop that starves the scroll frame budget and leaves the
     * grid with overlapping rows while scrolling.
     */
    const lastStructuralRevisionRef = useRef<number>(-1);
    useEffect(() => {
        const revision: number = grid.getRevision();
        if (revision !== lastStructuralRevisionRef.current) {
            lastStructuralRevisionRef.current = revision;
            for (const layer of [layers.left, layers.central, layers.right]) {
                if (layer.pool) layer.pool.invalidate();
            }
        }
        syncPool(false);
    }, [state]);

    useLayoutEffect(() => {
        if (options.animateRows) return;
        for (const layer of [layers.left, layers.central, layers.right]) {
            for (const pane of layer.panes) pane.cancelAnimation();
        }
    }, [options.animateRows]);

    useEffect(() => {
        return () => {
            if (scrollFrameRef.current.id) {
                cancelAnimationFrame(scrollFrameRef.current.id);
                scrollFrameRef.current.id = 0;
            }
            for (const layer of [layers.left, layers.central, layers.right]) {
                layer.pool?.destroy();
                layer.pool = null;
                layer.panes.length = 0;
                layer.pinnedPanes.clear();
                layer.paneMap = new WeakMap();
            }
            rowsLayerRef.current?.replaceChildren();
            pinnedLeftRowsLayerRef.current?.replaceChildren();
            pinnedRightRowsLayerRef.current?.replaceChildren();
        };
    }, []);

    const syncScrollPosition = (scrollTop: number, scrollLeft: number): void => {
        grid.setViewport({ scrollTop, scrollLeft });
        if (!isScrollActive() && pendingAnchorRef.current !== 0) {
            // The scroll settled — the deferred anchoring correction can be
            // applied now without fighting the user's input.
            flushPendingAnchor();
        }
        syncPoolRef.current?.(true);
    };

    const handleScroll = (_event: UIEvent<HTMLDivElement>): void => {
        const vertical: HTMLDivElement | null = viewportRef.current;
        const horizontal: HTMLDivElement | null = horizontalViewportRef.current;
        if (!vertical || !horizontal) return;
        const frame: typeof scrollFrameRef.current = scrollFrameRef.current;
        frame.top = vertical.scrollTop;
        frame.left = horizontal.scrollLeft;
        const now: number = performance.now();
        const previousSample: typeof scrollSampleRef.current = scrollSampleRef.current;
        const elapsed: number = Math.max(1, now - previousSample.time);
        const velocity: number =
            Math.max(
                Math.abs(vertical.scrollTop - previousSample.top),
                Math.abs(horizontal.scrollLeft - previousSample.left),
            ) / elapsed;
        const enteredFastScroll: boolean =
            velocity >= FAST_SCROLL_VELOCITY && previousSample.velocity < FAST_SCROLL_VELOCITY;
        scrollSampleRef.current = { top: vertical.scrollTop, left: horizontal.scrollLeft, time: now, velocity };
        lastScrollTimeRef.current = now;
        if (options.animateRows) {
            for (const layer of [layers.left, layers.central, layers.right]) {
                for (const pane of layer.panes) pane.cancelAnimation();
            }
        }

        // The scrollbar width is NOT measured here: reading `offsetWidth` /
        // clientWidth forces a synchronous layout of the whole page, and a
        // scroll event fires several times per frame during a thumb drag.
        // The ResizeObserver reports the content box size instead — it fires
        // exactly when the scrollbar appears or disappears.

        const scrollPosition: ReturnType<typeof grid.getScrollPosition> = grid.getScrollPosition();
        const largeVerticalJump: boolean =
            vertical.clientHeight > 0 &&
            Math.abs(vertical.scrollTop - scrollPosition.scrollTop) >= vertical.clientHeight;
        const largeHorizontalJump: boolean =
            horizontal.clientWidth > 0 &&
            Math.abs(horizontal.scrollLeft - scrollPosition.scrollLeft) >= horizontal.clientWidth;
        if (largeVerticalJump || largeHorizontalJump || enteredFastScroll) {
            if (frame.id) {
                window.cancelAnimationFrame(frame.id);
                frame.id = 0;
            }
            syncScrollPosition(vertical.scrollTop, horizontal.scrollLeft);
            return;
        }

        if (frame.id) return;
        frame.id = window.requestAnimationFrame(() => {
            frame.id = 0;
            // Read the live scroll position directly from the DOM. This is a
            // safety net for cases where scroll events are coalesced or missed
            // (e.g. releasing the mouse outside the scrollbar thumb). The rAF
            // always reflects the most recent scrollTop, even if the last
            // onScroll event was at a different intermediate position.
            const currentVertical: HTMLDivElement | null = viewportRef.current;
            const currentHorizontal: HTMLDivElement | null = horizontalViewportRef.current;
            syncScrollPosition(
                currentVertical ? currentVertical.scrollTop : frame.top,
                currentHorizontal ? currentHorizontal.scrollLeft : frame.left,
            );
        });
    };

    /** Resolves headless slot content into a ReactNode (see contentToReactNode). */
    const resolveSlotContent = (mount: SlotMount<T>, context: SlotRenderContext<T>): ReactNode => {
        const raw = typeof mount.content === "function" ? mount.content(context) : mount.content;
        return contentToReactNode<T>(raw, { registry: slotComponentsRef.current, context: () => context });
    };

    const renderSlotGroups = (mounts: SlotMount<T>[], context: SlotRenderContext<T>): ReactNode[] =>
        SLOT_POSITIONS.map((position) => {
            const content: { mount: SlotMount<T>; value: ReactNode }[] = mounts
                .filter((mount) => mount.position === position)
                .map((mount) => ({ mount, value: resolveSlotContent(mount, context) }))
                .filter((item) => hasRenderableContent(item.value));
            if (content.length === 0) return null;
            return (
                <div
                    key={position}
                    className={`omnigrid-slot-item-group omnigrid-slot-pos-${position}`}
                >
                    {content.map(({ mount, value }) => (
                        <div
                            key={mount.id}
                            className="omnigrid-slot-item"
                        >
                            {value}
                        </div>
                    ))}
                </div>
            );
        });

    const renderSlot = (slot: SlotName): ReactNode => {
        const mounts = grid.getSlotMounts(slot);
        if (mounts.length === 0) return null;

        const context: SlotRenderContext<T> = { api: grid, state: grid.getState(), slot };
        const groups: ReactNode[] = renderSlotGroups(mounts, context);
        if (groups.every((group) => group === null)) return null;

        const slotClass: string =
            slot === "down"
                ? "omnigrid-slot omnigrid-slot-bottom omnigrid-slot-down"
                : `omnigrid-slot omnigrid-slot-${slot}`;
        return <div className={slotClass}>{groups}</div>;
    };

    /** Renders slots that overlay the table body (absolute positioning, no layout shift). */
    const renderBodySlot = (slot: "bodyTop" | "bodyBottom"): ReactNode => {
        const mounts = grid.getSlotMounts(slot);
        if (mounts.length === 0) return null;

        const context: SlotRenderContext<T> = { api: grid, state: grid.getState(), slot };
        const groups: ReactNode[] = renderSlotGroups(mounts, context);
        if (groups.every((group) => group === null)) return null;

        return (
            <div
                className={`omnigrid-slot omnigrid-slot-${slot}`}
                style={{
                    bottom: slot === "bodyBottom" ? scrollbarInsets.bottom : undefined,
                    left: 0,
                    position: "absolute",
                    right: scrollbarInsets.right,
                    top: slot === "bodyTop" ? headerHeight : undefined,
                    zIndex: 3,
                }}
            >
                {groups}
            </div>
        );
    };

    /**
     * Resolves a React component, legacy headless renderer, or built-in overlay
     * for the active state.
     */
    function renderOverlayContent(overlay: OverlayState | undefined): ReactNode {
        if (!overlay || !overlay.type) return null;

        const registeredRenderer: OverlayComponent<T> | undefined =
            typeof overlay.component === "string"
                ? optionsRef.current.overlayComponents?.[overlay.component]
                : optionsRef.current.overlayComponents?.[overlay.type];
        const component: unknown =
            typeof overlay.component === "function" ||
            (typeof overlay.component === "object" && overlay.component !== null)
                ? overlay.component
                : registeredRenderer;
        const isLegacyRenderer: boolean = typeof component === "function" && component.length >= 2;
        if (component && !isLegacyRenderer) {
            return createElement(component as ComponentType<CoreOverlayComponentProps<T>>, {
                type: overlay.type,
                message: overlay.message,
                payload: overlay.payload,
                state: grid.getState(),
            });
        }

        const customRenderer: unknown = component ?? registeredRenderer;
        if (isLegacyRenderer && typeof customRenderer === "function") {
            return contentToReactNode(
                (customRenderer as (payload: unknown, state: GridState<T>) => unknown)(
                    overlay.payload,
                    grid.getState(),
                ),
                {
                    registry: slotComponentsRef.current,
                    context: buildRenderContext,
                },
            );
        }

        if (overlay.component !== undefined) {
            return contentToReactNode(overlay.payload, {
                registry: slotComponentsRef.current,
                context: buildRenderContext,
            });
        }

        return renderDefaultOverlay(overlay);
    }

    const pinnedLeftWidth = viewportData.pinnedLeftColumns.reduce((sum, item) => sum + item.width, 0);
    const pinnedRightWidth = viewportData.pinnedRightColumns.reduce((sum, item) => sum + item.width, 0);
    const scrollableWidth = Math.max(0, viewportData.totalWidth - pinnedLeftWidth - pinnedRightWidth);
    const hasPinnedLeft = pinnedLeftWidth > 0;
    const hasPinnedRight = pinnedRightWidth > 0;
    const hasPins = hasPinnedLeft || hasPinnedRight;
    const centralWidth = hasPins
        ? `${scrollableWidth}px`
        : `max(calc(100% - ${verticalScrollbarWidth}px), ${viewportData.totalWidth}px)`;
    const rowTotalHeight = viewportData.totalHeight;
    const scrollableContentWidth = viewportData.totalWidth + verticalScrollbarWidth;

    // Horizontal overflow mode. The scroll container must only expose a
    // horizontal scrollbar when the content genuinely overflows it
    // (totalWidth > clientWidth). Using `overflow-x: hidden` when the content
    // fits makes it impossible for a sub-pixel rounding (fractional 100%,
    // border-box borders, etc.) to turn `scrollWidth > clientWidth` by 1px
    // and flash a phantom horizontal scrollbar. The pinned panes still stick
    // correctly on the horizontal axis because sticky positioning is not
    // affected by the clip.
    const needsHorizontalScroll = viewportData.totalWidth > grid.getState().viewport.width;

    const renderHeaderExtensions = (item: PooledColumn<T>, position: ColumnHeaderExtensionPosition): ReactNode[] => {
        const params: HeaderRenderParams<T> = { column: item.column, index: item.index };
        return grid.getHeaderExtensions(position).map((extension) => {
            const content: ReactNode = contentToReactNode(extension.render(params), {
                registry: slotComponentsRef.current,
                context: buildRenderContext,
            });
            if (!hasRenderableContent(content)) return null;

            const wrapper: "div" | "span" = position === "overlay" ? "div" : "span";
            const className: string =
                position === "overlay" ? "omnigrid-header-overlay-item" : "omnigrid-header-extension";
            return createElement(wrapper, { key: extension.id, className }, content);
        });
    };

    const renderHeaderCells = (columns: PooledColumn<T>[], originX: number): ReactNode =>
        columns.map((item) => {
            const deepestDepth: number = hasGroups ? (viewportData.columnGroupDepth.get(item.index) ?? -1) : -1;
            const gapRows: number = headerRowCount - 1 - deepestDepth;
            const fullHeight: boolean = gapRows > 0;

            const headerParams: HeaderRenderParams<T> = { column: item.column, index: item.index };
            const className: string = resolveHeaderClasses(item.column, headerParams, fullHeight);
            const customHeaderStyle: HeaderStyle = resolveHeaderStyle(item.column, headerParams);

            const headerAlign: CellAlign | undefined = item.column.headerAlign ?? item.column.align;
            const headerJustify: string | undefined =
                headerAlign === "center"
                    ? "center"
                    : headerAlign === "right"
                      ? "flex-end"
                      : headerAlign === "left"
                        ? "flex-start"
                        : undefined;
            const headerStartExtensions: ReactNode[] = renderHeaderExtensions(item, "start");
            const headerEndExtensions: ReactNode[] = renderHeaderExtensions(item, "end");
            const headerOverlayExtensions: ReactNode[] = renderHeaderExtensions(item, "overlay");
            const hasFilterTrigger: boolean = grid.hasFilterMenu() && (item.column as any).filterable !== false;
            const hasHeaderTools: boolean =
                Boolean(item.column.sortState) || hasFilterTrigger || headerEndExtensions.length > 0;
            const headerContent: ReactNode = item.column.headerRenderer
                ? contentToReactNode(item.column.headerRenderer(item.column), {
                      registry: slotComponentsRef.current,
                      context: buildRenderContext,
                  })
                : getGroupColumnRole(item.column, grid.getState().groupBy, grid.getState().groupColumnMode)
                        .isGroupColumn && grid.getState().groupColumnMode === "single"
                  ? grid.getState().groupColumnHeader
                  : (item.column.header ?? "");
            const headerCellLayout: CSSProperties = {
                alignItems: "center",
                display: "flex",
                fontWeight: 600,
                overflow: "hidden",
                padding: `0 calc(12px * var(--omnigrid-scale, 1))`,
                whiteSpace: "nowrap",
                ...(customHeaderStyle as CSSProperties),
                position: "absolute",
                left: Math.round(item.offset - originX),
                top: fullHeight ? -(gapRows * headerRowHeight) : 0,
                bottom: 0,
                touchAction: "none",
                visibility: isViewportMeasured ? undefined : "hidden",
                width: item.width,
            };
            const headerContentLayout: CSSProperties = {
                alignItems: "center",
                display: "flex",
                flex: "1 1 auto",
                justifyContent: headerJustify,
                minWidth: 0,
                overflow: "hidden",
            };

            return (
                <div
                    key={item.column.id}
                    role="columnheader"
                    aria-colindex={getVisibleNavigationColumns().findIndex((column) => column.id === item.column.id) + 1}
                    className={className}
                    data-sort={item.column.sortState}
                    data-sort-index={item.column.sortIndex}
                    data-sortable={item.column.sortable === true ? "true" : undefined}
                    data-movable={item.column.movable === true ? "true" : undefined}
                    draggable={item.column.movable === true}
                    aria-sort={
                        item.column.sortState === "asc"
                            ? "ascending"
                            : item.column.sortState === "desc"
                              ? "descending"
                              : "none"
                    }
                    onClick={(event) =>
                        item.column.stopHeaderClick
                            ? event.stopPropagation()
                            : grid.headerClick(item.column.id, event.shiftKey || event.ctrlKey || event.metaKey)
                    }
                    onDragStart={(event) => {
                        if (item.column.movable !== true) {
                            event.preventDefault();
                            return;
                        }
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData(COLUMN_DRAG_TYPE, item.column.id);
                        grid.emit("columnDragStart", { columnId: item.column.id });
                    }}
                    onDragOver={(event) => {
                        if (!Array.from(event.dataTransfer.types).includes(COLUMN_DRAG_TYPE)) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                    }}
                    onDragEnd={() => grid.emit("columnDragEnd", { columnId: item.column.id })}
                    onDrop={(event) => {
                        const sourceColumnId: string = event.dataTransfer.getData(COLUMN_DRAG_TYPE);
                        if (!sourceColumnId) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const bounds: DOMRect = event.currentTarget.getBoundingClientRect();
                        const position: ColumnDropPosition =
                            event.clientX < bounds.left + bounds.width / 2 ? "before" : "after";
                        grid.emit("columnDrop", {
                            sourceColumnId,
                            targetColumnId: item.column.id,
                            position,
                        });
                    }}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") grid.headerClick(item.column.id);
                    }}
                    tabIndex={0}
                    style={headerCellLayout}
                >
                    {headerStartExtensions.length > 0 && (
                        <span className="omnigrid-header-start">{headerStartExtensions}</span>
                    )}
                    <div
                        className="omnigrid-header-main"
                        style={headerContentLayout}
                    >
                        {item.column.headerRenderer ? (
                            headerContent
                        ) : (
                            <span
                                className="omnigrid-header-label"
                                style={{
                                    flex: "1 1 auto",
                                    minWidth: 0,
                                    textAlign: headerAlign ?? "left",
                                }}
                            >
                                {headerContent}
                            </span>
                        )}
                    </div>
                    {hasHeaderTools && (
                        <span className="omnigrid-header-tools">
                            {item.column.sortState && (
                                <span
                                    className="omnigrid-sort-indicator"
                                    aria-hidden="true"
                                >
                                    {contentToReactNode(
                                        item.column.sortState === "asc"
                                            ? grid.icons.get("arrow-up")
                                            : grid.icons.get("arrow-down"),
                                        {
                                            registry: slotComponentsRef.current,
                                            context: buildRenderContext,
                                        },
                                    )}
                                    {item.column.sortIndex !== undefined && (
                                        <span className="omnigrid-sort-priority">{item.column.sortIndex}</span>
                                    )}
                                </span>
                            )}
                            {hasFilterTrigger && (
                                <button
                                    type="button"
                                    className="omnigrid-filter-trigger"
                                    data-omnigrid-filter-trigger=""
                                    data-active={isColumnFiltered(item.column) ? "true" : undefined}
                                    aria-label={`Filter ${item.column.header ?? item.column.id}`}
                                    aria-haspopup="dialog"
                                    tabIndex={-1}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        const rect: DOMRect = event.currentTarget.getBoundingClientRect();
                                        grid.requestFilterMenu(item.column.id, {
                                            x: rect.left,
                                            y: rect.top,
                                            width: rect.width,
                                            height: rect.height,
                                        });
                                    }}
                                    onKeyDown={(event) => event.stopPropagation()}
                                >
                                    <svg
                                        viewBox="0 0 24 24"
                                        width="12"
                                        height="12"
                                        fill="currentColor"
                                        aria-hidden="true"
                                    >
                                        <path d="M3 4h18l-7 8.5V20l-4-2v-5.5z" />
                                    </svg>
                                </button>
                            )}
                            {headerEndExtensions}
                        </span>
                    )}
                    {headerOverlayExtensions.length > 0 && (
                        <div className="omnigrid-header-overlay">{headerOverlayExtensions}</div>
                    )}
                </div>
            );
        });

    const renderGroupCells = (depth: number, columns: PooledColumn<T>[], originX: number): ReactNode =>
        computeGroupSegments(viewportData.columnGroups, columns, depth, originX).map((segment, index) => {
            const groupParams: HeaderGroupRenderParams<T> = {
                group: segment.group,
                column: segment.group,
                depth,
                columnCount: segment.columnCount,
            };

            const className: string = resolveGroupHeaderClasses(segment.group, groupParams);
            const customGroupStyle: HeaderStyle = resolveGroupHeaderStyle(segment.group, groupParams);

            const groupHeaderAlign: CellAlign | undefined = segment.group.headerAlign;
            const groupJustify: string =
                groupHeaderAlign === "left" ? "flex-start" : groupHeaderAlign === "right" ? "flex-end" : "center";
            const groupCellLayout: CSSProperties = {
                alignItems: "center",
                display: "flex",
                fontWeight: 600,
                justifyContent: groupJustify,
                overflow: "hidden",
                padding: `0 calc(12px * var(--omnigrid-scale, 1))`,
                whiteSpace: "nowrap",
                ...(customGroupStyle as CSSProperties),
                position: "absolute",
                left: Math.round(segment.left),
                top: 0,
                bottom: 0,
                visibility: isViewportMeasured ? undefined : "hidden",
                width: segment.width,
            };

            return (
                <div
                    key={`${depth}:${index}:${segment.group.id}`}
                    role="columnheader"
                    className={className}
                    data-movable={segment.group.movable === true ? "true" : undefined}
                    draggable={segment.group.movable === true}
                    aria-colspan={segment.columnCount}
                    onDragStart={(event) => {
                        if (segment.group.movable !== true) {
                            event.preventDefault();
                            return;
                        }
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData(COLUMN_DRAG_TYPE, segment.group.id);
                        grid.emit("columnDragStart", { columnId: segment.group.id });
                    }}
                    onDragOver={(event) => {
                        if (!Array.from(event.dataTransfer.types).includes(COLUMN_DRAG_TYPE)) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                    }}
                    onDragEnd={() => grid.emit("columnDragEnd", { columnId: segment.group.id })}
                    onDrop={(event) => {
                        const sourceColumnId: string = event.dataTransfer.getData(COLUMN_DRAG_TYPE);
                        if (!sourceColumnId) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const bounds: DOMRect = event.currentTarget.getBoundingClientRect();
                        const position: ColumnDropPosition =
                            event.clientX < bounds.left + bounds.width / 2 ? "before" : "after";
                        grid.emit("columnDrop", {
                            sourceColumnId,
                            targetColumnId: segment.group.id,
                            position,
                        });
                    }}
                    style={groupCellLayout}
                >
                    {segment.group.headerRenderer ? (
                        contentToReactNode(segment.group.headerRenderer(segment.group), {
                            registry: slotComponentsRef.current,
                            context: buildRenderContext,
                        })
                    ) : (
                        <span
                            className="omnigrid-header-label"
                            style={{ textAlign: groupHeaderAlign ?? "center" }}
                        >
                            {segment.group.header ?? ""}
                        </span>
                    )}
                </div>
            );
        });

    /**
     * Header stack: `headerRowCount` group rows (one per depth) above the leaf
     * header row. Each pane renders its own stack with the same geometry.
     */
    const renderHeader = (
        columns: PooledColumn<T>[],
        originX: number,
        width: number | string,
        isPinned = false,
    ): ReactNode => (
        <div
            className="omnigrid-header"
            style={{
                height: headerHeight,
                overflow: "visible",
                position: "relative",
                zIndex: isPinned ? 4 : 2,
                width,
            }}
        >
            <div role="rowgroup">
                {Array.from({ length: headerRowCount }, (_, depth) => (
                    <div
                        key={`group-row-${depth}`}
                        role="row"
                        aria-rowindex={depth + 1}
                        className="omnigrid-header-row omnigrid-header-group-row"
                        style={{
                            height: headerRowHeight,
                            left: 0,
                            overflow: "hidden",
                            position: "absolute",
                            top: depth * headerRowHeight,
                            width: "100%",
                        }}
                    >
                        {renderGroupCells(depth, columns, originX)}
                    </div>
                ))}
                <div
                    role="row"
                    aria-rowindex={headerRowCount + 1}
                    className="omnigrid-header-row"
                    style={{
                        height: headerRowHeight,
                        left: 0,
                        overflow: "visible",
                        position: "absolute",
                        top: headerRowCount * headerRowHeight,
                        width: "100%",
                    }}
                >
                    {renderHeaderCells(columns, originX)}
                </div>
            </div>
        </div>
    );

    const renderRowsLayer = (ref: React.MutableRefObject<HTMLDivElement | null>, width: number | string) => (
        <div
            ref={ref}
            data-pool-layer="true"
            role="rowgroup"
            style={{
                height: autoHeight ? viewportData.totalHeight : Math.max(0, state.viewport.height - headerHeight),
                left: 0,
                overflow: "hidden",
                position: "relative",
                visibility: isViewportMeasured ? undefined : "hidden",
                width,
                // Force own compositing layer to fix Edge 1px sticky shift during scroll
                transform: "translateZ(0)",
                willChange: "transform",
                backfaceVisibility: "hidden",
            }}
        />
    );

    return (
        <OmnigridPortalProvider>
            <div
                className="omnigrid-root"
                ref={handleRootRef}
                style={rootStyle}
            >
                <div
                    className="omnigrid-layout"
                    ref={layoutRef}
                    style={{
                        ...gridStyle,
                        height: layoutHeight,
                        ...(sizingMode === "fill" ? { flex: "1 1 0", minHeight: 0 } : {}),
                        position: "relative",
                        ...(isFullOverlay ? { overflow: "hidden" } : {}),
                    }}
                >
                    {renderSlot("top")}
                    <div className="omnigrid-layout-body">
                        {renderSlot("left")}
                        <div
                            className="omnigrid-viewport-container"
                            style={{
                                flex: "1 1 0",
                                minHeight: 0,
                                minWidth: 0,
                                position: "relative",
                                width: "100%",
                            }}
                        >
                            <div
                                ref={horizontalViewportRef}
                                role="grid"
                                aria-label={ariaLabel}
                                aria-rowcount={
                                    grid.getRows().length +
                                    viewportData.pinnedBottomRows.filter((item) => item.row.totalKind === "grand").length +
                                    headerRowCount +
                                    1
                                }
                                aria-colcount={getVisibleNavigationColumns().length}
                                data-horizontal-scroll-viewport="true"
                                className={viewportClassName}
                                onScroll={handleScroll}
                                style={{
                                    ...viewportStyle,
                                    flex: "1 1 0",
                                    height: autoHeight ? Math.min(measuredHeight, AUTO_HEIGHT_MAX) : "100%",
                                    minHeight: Math.min(minViewportHeight, AUTO_HEIGHT_MAX),
                                    minWidth: 0,
                                    overflowX: overlayBlocksHorizontalScroll
                                        ? "hidden"
                                        : needsHorizontalScroll
                                          ? "auto"
                                          : "hidden",
                                    overflowY: "hidden",
                                    position: "relative",
                                    scrollbarGutter: "auto",
                                    touchAction: "pan-x",
                                    width: "100%",
                                }}
                            >
                                <div
                                    className="omnigrid-header-viewport"
                                    style={{
                                        display: "flex",
                                        height: headerHeight,
                                        overflow: "visible",
                                        position: "relative",
                                        width: `max(100%, ${scrollableContentWidth}px)`,
                                        zIndex: 4,
                                    }}
                                >
                                    {hasPinnedLeft && (
                                        <div
                                            className="omnigrid-pinned omnigrid-pinned-left"
                                            style={{
                                                height: "100%",
                                                left: 0,
                                                position: "sticky",
                                                top: 0,
                                                width: `${pinnedLeftWidth}px`,
                                                zIndex: 3,
                                            }}
                                        >
                                            {renderHeader(
                                                viewportData.pinnedLeftColumns,
                                                0,
                                                `${pinnedLeftWidth}px`,
                                                true,
                                            )}
                                        </div>
                                    )}
                                    <div
                                        className="omnigrid-scrollable"
                                        style={{
                                            flex: hasPins ? `1 0 ${scrollableWidth}px` : "1 1 auto",
                                            minWidth: 0,
                                            position: "relative",
                                            width: centralWidth,
                                            zIndex: 1,
                                        }}
                                    >
                                        {renderHeader(viewportData.columns, pinnedLeftWidth, "100%", false)}
                                    </div>
                                    {hasPinnedRight && (
                                        <div
                                            className="omnigrid-pinned omnigrid-pinned-right"
                                            style={{
                                                height: "100%",
                                                position: "sticky",
                                                right: verticalScrollbarWidth,
                                                top: 0,
                                                width: `${pinnedRightWidth}px`,
                                                zIndex: 3,
                                            }}
                                        >
                                            {renderHeader(
                                                viewportData.pinnedRightColumns,
                                                pinnedLeftWidth + scrollableWidth,
                                                `${pinnedRightWidth}px`,
                                                true,
                                            )}
                                        </div>
                                    )}
                                    <div
                                        aria-hidden="true"
                                        className="omnigrid-header-scrollbar-cap"
                                        style={{
                                            background: "var(--omnigrid-header-background)",
                                            borderBottom: "1px solid var(--omnigrid-header-border)",
                                            flex: `0 0 ${verticalScrollbarWidth}px`,
                                            position: "sticky",
                                            right: 0,
                                            zIndex: 4,
                                        }}
                                    />
                                </div>
                                <div
                                    ref={contentRef}
                                    data-row-content="true"
                                    style={{
                                        display: "flex",
                                        height: autoHeight
                                            ? rowTotalHeight
                                            : Math.max(0, state.viewport.height - headerHeight),
                                        position: "relative",
                                        width: `max(100%, ${scrollableContentWidth}px)`,
                                    }}
                                >
                                    {hasPinnedLeft && (
                                        <div
                                            className="omnigrid-pinned omnigrid-pinned-left"
                                            style={{
                                                height: "100%",
                                                left: 0,
                                                position: "sticky",
                                                top: 0,
                                                width: `${pinnedLeftWidth}px`,
                                                zIndex: 3,
                                            }}
                                        >
                                            {renderRowsLayer(pinnedLeftRowsLayerRef, `${pinnedLeftWidth}px`)}
                                        </div>
                                    )}
                                    <div
                                        className="omnigrid-scrollable"
                                        style={{
                                            flex: hasPins ? `1 0 ${scrollableWidth}px` : "1 1 auto",
                                            minWidth: 0,
                                            position: "relative",
                                            width: centralWidth,
                                            zIndex: 1,
                                        }}
                                    >
                                        {renderRowsLayer(rowsLayerRef, "100%")}
                                    </div>
                                    {hasPinnedRight && (
                                        <div
                                            className="omnigrid-pinned omnigrid-pinned-right"
                                            style={{
                                                height: "100%",
                                                position: "sticky",
                                                right: verticalScrollbarWidth,
                                                top: 0,
                                                width: `${pinnedRightWidth}px`,
                                                zIndex: 3,
                                            }}
                                        >
                                            {renderRowsLayer(pinnedRightRowsLayerRef, `${pinnedRightWidth}px`)}
                                        </div>
                                    )}
                                    <div
                                        ref={viewportRef}
                                        data-scroll-viewport="true"
                                        data-vertical-scroll-viewport="true"
                                        className="omnigrid-vertical-scrollport"
                                        onScroll={handleScroll}
                                        style={{
                                            flex: `0 0 ${verticalScrollbarWidth}px`,
                                            height: autoHeight
                                                ? Math.min(rowTotalHeight, Math.max(0, AUTO_HEIGHT_MAX - headerHeight))
                                                : Math.max(0, state.viewport.height - headerHeight),
                                            overflowX: "hidden",
                                            overflowY: verticalScrollbarWidth > 0 ? "auto" : "hidden",
                                            position: "sticky",
                                            right: 0,
                                            scrollbarGutter: "auto",
                                            visibility: isViewportMeasured ? undefined : "hidden",
                                            zIndex: 5,
                                        }}
                                    >
                                        <div
                                            ref={verticalContentRef}
                                            aria-hidden="true"
                                            style={{ height: rowTotalHeight, width: 1 }}
                                        />
                                    </div>
                                </div>
                            </div>
                            {renderBodySlot("bodyTop")}
                            {renderBodySlot("bodyBottom")}
                            {overlayState.type && overlayScope === "bodyOnly" && (
                                <div
                                    className="omnigrid-overlay omnigrid-overlay-body"
                                    role="status"
                                    style={{
                                        bottom: 0,
                                        left: 0,
                                        pointerEvents: "auto",
                                        position: "absolute",
                                        right: 0,
                                        top: headerHeight,
                                        width: "100%",
                                        zIndex: 4,
                                    }}
                                >
                                    {renderOverlayContent(overlayState)}
                                </div>
                            )}
                        </div>
                        {renderSlot("right")}
                    </div>
                    {renderSlot("bottom")}
                    <PopupHost
                        grid={grid}
                        controlRenderers={controlRenderersRef.current}
                    />
                    <CellTooltipLayer
                        viewportRef={rootElementRef}
                        renderer={cellTooltipRenderer}
                        className={cellTooltipClassName}
                        resolveCellTooltip={(columnId) => columnTooltipOptions.get(columnId)}
                    />
                    {overlayState.type && isFullOverlay && (
                        <div
                            className="omnigrid-overlay omnigrid-overlay-full"
                            role="status"
                        >
                            {renderOverlayContent(overlayState)}
                        </div>
                    )}
                </div>
            </div>
        </OmnigridPortalProvider>
    );
}
