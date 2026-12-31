<script lang="ts" generics="T">
    import { mount, onMount, unmount } from "svelte";
    import {
        DomPool,
        flattenColumns,
        getGridNavigationTarget,
        getCellValue,
        isActiveCondition,
        createCellEditorDescriptor,
        getCellEditorType,
        type CellEditorType,
        type ActiveCell,
        type CellSpan,
        type CellRenderParams,
        type ColumnHeaderExtension,
        type ColumnHeaderExtensionPosition,
        type ColumnDef,
        type ColumnGroupDef,
        type ColumnLeafDef,
        type ColumnStyleParams,
        type FilterModel,
        type Grid,
        type GridPlugin,
        type GridState,
        type GroupRowNode,
        type HeaderRenderParams,
        type GroupRowRenderParams,
        type HeaderGroupRenderParams,
        type HeaderStyle,
        type OverlayComponentProps,
        type OverlayScope,
        type OverlayState,
        type OverlayType,
        type PooledRow,
        type RowClickEvent,
        type RowId,
        type RowSpanLayout,
        type RowRenderParams,
        type RowStyle,
        type UIPopupDescriptor,
        type SlotMount,
        type SlotName,
        type SlotPosition,
        type SlotRenderContext,
        type SlotNodeContent,
        type UIControlDescriptor,
        type ViewportData,
    } from "@omnigrid/core";
    import type { Component, Snippet } from "svelte";
    import SnippetRenderer from "./SnippetRenderer.svelte";
    import { hasBoundedFillHeight, hasBoundedFillParentHeight } from "./fillHeight.js";
    import { computeGroupSegments } from "./groupHeader.js";
    import {
        getColumnPresentationValues,
        resolveCellClasses,
        resolveCellStyle,
        resolveColumnPresentation,
        type ResolvedColumnPresentation,
    } from "./styling.js";
    import type {
        SvelteCellTooltipParams,
        SvelteCellTooltipRenderContext,
        SvelteCellTooltipRenderer,
        SvelteColumnLeafDef,
        SvelteControlRendererParams,
        SvelteGridOptions,
        SvelteGridStyle,
        GridSizingMode,
        OmniGridProps,
        SvelteOverlayRenderer,
        SvelteSlotComponentParams,
        SvelteSlotComponentRegistry,
        SvelteTotalCellRenderParams,
    } from "./types.js";
    import { materializeCheckboxControl, materializeSlotContent, resolveControlIcon } from "./slotContent.js";
    import { useGrid } from "./useGrid.svelte.js";

    const COLUMN_DRAG_TYPE: string = "application/x-omnigrid-column";
    const FILL_ZERO_HEIGHT_FALLBACK: number = 300;
    const AUTO_HEIGHT_MAX: number = 600;
    const OFFSCREEN_X: number = -200000;

    interface MountedSnippet<TParams> {
        update(snippet: Snippet<[TParams]>, params: TParams): void;
        dispose(): void;
    }

    interface SnippetRendererProps<TParams> {
        version: number;
        getSnippet: () => Snippet<[TParams]>;
        getParams: () => TParams;
    }

    interface ScrollSample {
        top: number;
        left: number;
        time: number;
        velocity: number;
    }

    interface TouchScrollStart {
        clientX: number;
        clientY: number;
        scrollTop: number;
    }

    interface PooledCell<T> {
        element: HTMLDivElement;
        content: HTMLDivElement;
        snippet: MountedSnippet<CellRenderParams<T>> | null;
        groupSnippet: MountedSnippet<GroupRowRenderParams<T>> | null;
        totalSnippet: MountedSnippet<SvelteTotalCellRenderParams<T>> | null;
        editorNode: Node | null;
        editorSnippet: MountedSnippet<SvelteControlRendererParams> | null;
        editorCleanups: Set<() => void>;
        editorType: CellEditorType | null;
        editorDraftValue: unknown;
        editorError: string | undefined;
        flashKey: string | null;
        flashTimestamp: number | undefined;
    }

    interface ResolvedCellContent<T> {
        content: unknown;
        params?: CellRenderParams<T>;
        groupParams?: GroupRowRenderParams<T>;
        totalParams?: SvelteTotalCellRenderParams<T>;
        paddingLeft?: number;
    }

    interface PoolLayer<T> {
        rowsLayer: HTMLDivElement | null;
        columns: ViewportData<T>["columns"];
        viewportData: ViewportData<T> | null;
        originX: number;
        width: number;
        pool: DomPool<unknown> | null;
        revision: number;
        data: unknown[] | null;
        scrollTop: number;
        animationPositions: Map<RowId, number> | null;
        columnsKey: string;
        pinnedRows: Map<string, { host: HTMLDivElement; row: GroupRowNode<T> | null; columnsKey: string }>;
    }

    interface RowSpanLayouts {
        central: RowSpanLayout | null;
        left: RowSpanLayout | null;
        right: RowSpanLayout | null;
    }

    interface TouchTap {
        timestamp: number;
        clientX: number;
        clientY: number;
    }

    interface PendingTouchTap extends TouchTap {
        isDoubleTap: boolean;
    }

    interface RowSpanCache<T> {
        revision: number;
        columns: ColumnLeafDef<T>[] | null;
        offsets: ViewportData<T>["columnOffsets"] | null;
        pinnedLeftColumns: ColumnLeafDef<T>[] | null;
        pinnedLeftOffsets: ViewportData<T>["pinnedLeftOffsets"] | null;
        pinnedRightColumns: ColumnLeafDef<T>[] | null;
        pinnedRightOffsets: ViewportData<T>["pinnedRightOffsets"] | null;
        layouts: Map<number, RowSpanLayouts>;
    }

    interface CellTooltipOptions {
        renderer?: SvelteCellTooltipRenderer;
        className?: string;
    }

    interface ScaleUpdatableSelectionPlugin<T> extends GridPlugin<T> {
        updateOptions(options: { selectionColumnWidth: number }): void;
    }

    let {
        options: optionsProp = {},
        height,
        sizingMode: sizingModeProp,
        minHeight = 3,
        className = "",
        ariaLabel = "Data grid",
        borderRadius,
        style = "",
        onGridReady,
        ...directOptions
    }: OmniGridProps<T> = $props();
    let options: Omit<SvelteGridOptions<T>, "onGridReady"> = $derived({ ...optionsProp, ...directOptions });
    let suppressRowHoverHighlight: boolean = $derived(options.suppressRowHoverHighlight ?? false);
    let suppressColumnBorders: boolean = $derived(options.suppressColumnBorders ?? false);
    let sizingMode: GridSizingMode = $derived(sizingModeProp ?? (height !== undefined ? "fixed" : "fill"));
    let cellFlashDurationMs: number | false = $derived.by(() => {
        const cellFlash: boolean | number | undefined = options.cellFlash;
        return cellFlash === true ? 1000 : typeof cellFlash === "number" && cellFlash > 0 ? cellFlash : false;
    });
    let fillHeight: number | null = $state(null);
    const touchDoubleTapDelayMs: number = 500;
    const touchDoubleTapDistancePx: number = 28;

    // The effect below applies changed prop references to this initial core instance.
    // svelte-ignore state_referenced_locally
    const controller = useGrid(options);
    const grid: Grid<T> = controller.grid;
    let gridState: GridState<T> = $derived(controller.state);
    let lastRowClassState: GridState<T> | null = null;
    let lastRowClassOptions: Omit<SvelteGridOptions<T>, "onGridReady"> | null = null;

    const columnPresentationCache: Map<string, { revision: number; presentation: ResolvedColumnPresentation }> = new Map();

    const getColumnPresentation = (column: ColumnLeafDef<T>): ResolvedColumnPresentation => {
        const revision: number = grid.getRevision();
        const cached = columnPresentationCache.get(column.id);
        if (cached && cached.revision === revision) return cached.presentation;

        const values: unknown[] = getColumnPresentationValues(column, () => grid.getProcessedData(), getCellValue);
        const params: ColumnStyleParams<T> = {
            column,
            values,
            api: grid,
            state: grid.getState(),
        };
        const presentation: ResolvedColumnPresentation = resolveColumnPresentation(column, params);
        columnPresentationCache.set(column.id, { revision, presentation });
        return presentation;
    };

    let horizontalViewport: HTMLDivElement;
    let verticalViewport: HTMLDivElement;
    let headerViewport: HTMLDivElement;
    let headerRow: HTMLDivElement;
    let leftHeaderPane: HTMLDivElement;
    let centralHeaderPane: HTMLDivElement;
    let rightHeaderPane: HTMLDivElement;
    let headerScrollbarCap: HTMLDivElement;
    let rowContent: HTMLDivElement;
    let viewportContainer: HTMLDivElement;
    let leftRowsPane: HTMLDivElement;
    let centralRowsPane: HTMLDivElement;
    let rightRowsPane: HTMLDivElement;
    let leftRowsLayer: HTMLDivElement;
    let rowsLayer: HTMLDivElement;
    let rightRowsLayer: HTMLDivElement;
    let verticalSpacer: HTMLDivElement;
    let topSlot: HTMLDivElement;
    let bottomSlot: HTMLDivElement;
    let leftSlot: HTMLDivElement;
    let rightSlot: HTMLDivElement;
    let bodyTopSlot: HTMLDivElement;
    let bodyBottomSlot: HTMLDivElement;
    let bodyOverlay: HTMLDivElement;
    let showValidationTooltip: ((anchor: HTMLElement, message: string) => void) | null = null;
    let hideValidationTooltip: ((anchor?: HTMLElement) => void) | null = null;
    let fullOverlay: HTMLDivElement;
    let rootElement: HTMLDivElement;
    let mounted: boolean = $state(false);
    let refreshPopup: (() => void) | null = null;
    let pendingCellNavigation: { rowIndex: number; columnId: string; edit: boolean } | null = null;

    const layers: { left: PoolLayer<T>; center: PoolLayer<T>; right: PoolLayer<T> } = {
        left: {
            rowsLayer: null,
            columns: [],
            viewportData: null,
            originX: 0,
            width: 0,
            pool: null,
            revision: -1,
            data: null,
            scrollTop: 0,
            animationPositions: null,
            columnsKey: "",
            pinnedRows: new Map(),
        },
        center: {
            rowsLayer: null,
            columns: [],
            viewportData: null,
            originX: 0,
            width: 0,
            pool: null,
            revision: -1,
            data: null,
            scrollTop: 0,
            animationPositions: null,
            columnsKey: "",
            pinnedRows: new Map(),
        },
        right: {
            rowsLayer: null,
            columns: [],
            viewportData: null,
            originX: 0,
            width: 0,
            pool: null,
            revision: -1,
            data: null,
            scrollTop: 0,
            animationPositions: null,
            columnsKey: "",
            pinnedRows: new Map(),
        },
    };
    const spanCache: RowSpanCache<T> = {
        revision: -1,
        columns: null,
        offsets: null,
        pinnedLeftColumns: null,
        pinnedLeftOffsets: null,
        pinnedRightColumns: null,
        pinnedRightOffsets: null,
        layouts: new Map(),
    };
    let headerColumnsKey: string = "";
    let previousHeaderColumnDefinitions: GridState<T>["columns"] | null = null;
    let previousSelectionState: unknown;
    let currentScrollTop: number = 0;
    let frameId: number = 0;
    let heightFlushFrameId: number = 0;
    let anchorFlushTimerId: number = 0;
    let lastScrollTime: number = 0;
    let pendingHeightCount: number = 0;
    let pendingHeightCorrection: number = 0;
    let pendingAnchorCorrection: number = 0;
    let scrollSample: ScrollSample = { top: 0, left: 0, time: 0, velocity: 0 };
    let previousGroupViews: ViewportData<T>["columnGroups"] = [];
    const boundRows: WeakMap<object, PooledRow<unknown>> = new WeakMap();
    const rowAnimations: Map<HTMLDivElement, Animation> = new Map();
    const rowResizeObservers: WeakMap<object, ResizeObserver> = new WeakMap();
    const rowMeasureVersions: WeakMap<object, number> = new WeakMap();
    const appliedRowStyleKeys: WeakMap<object, string[]> = new WeakMap();
    const pooledCellsByRow: WeakMap<object, PooledCell<T>[]> = new WeakMap();
    const appliedCellStyleKeys: WeakMap<HTMLDivElement, string[]> = new WeakMap();
    const activeSnippetDisposers: Set<() => void> = new Set();
    const slotSnippetDisposers: Set<() => void> = new Set();
    const slotControlDisposers: Set<() => void> = new Set();
    const headerExtensionSnippetDisposers: Set<() => void> = new Set();
    const headerExtensionControlDisposers: Set<() => void> = new Set();
    let headerSnippetMounts: MountedSnippet<ColumnDef<T>>[] = [];
    let headerExtensionsSnapshot: ColumnHeaderExtension<T>[] = [];
    let previousHeaderRenderers: Array<ColumnLeafDef<T>["headerRenderer"]> = [];
    let previousGroupHeaderRenderers: Array<ColumnGroupDef<T>["headerRenderer"]> = [];
    let activeOverlaySnippet: MountedSnippet<OverlayComponentProps<T>> | null = null;
    let activeOverlaySnippetDefinition: Snippet<[OverlayComponentProps<T>]> | null = null;
    let activeOverlayTarget: HTMLDivElement | null = null;
    let activeOverlayState: OverlayState | null = null;
    let activeOverlayGridState: GridState<T> | null = null;
    let activeOverlayRenderers: SvelteGridOptions<T>["overlayComponents"] = undefined;
    let tooltipColumns: GridState<T>["columns"] | null = null;
    const columnTooltipOptions: Map<string, CellTooltipOptions> = new Map();
    let lastCssScale: number | undefined;
    let lastCssScalePlugins: GridPlugin<T>[] | undefined;
    let filterModelSnapshot: FilterModel = {};
    const FAST_SCROLL_VELOCITY: number = 2;
    const SCROLL_IDLE_WINDOW: number = 150;

    let rootStyle: string = $derived.by(() => {
        const objectStyleHeight: string | number | undefined = typeof style === "string" ? undefined : style.height;
        const heightStyle: string =
            sizingMode === "fixed"
                ? `height: ${typeof height === "number" ? `${height}px` : height};`
                : sizingMode === "fill"
                  ? `height: ${
                        objectStyleHeight !== undefined ? cssStyleValue("height", objectStyleHeight) : fillHeight === null ? "100%" : `${fillHeight}px`
                    };`
                  : "";
        const scaleStyle: string = options.scale !== undefined ? `--omnigrid-scale: ${options.scale};` : "";
        const borderRadiusStyle: string = borderRadius !== undefined ? `--omnigrid-border-radius: ${borderRadius}px;` : "";
        const cellFlashStyle: string = cellFlashDurationMs !== false ? `--omnigrid-flash-duration: ${cellFlashDurationMs}ms;` : "";
        const legacyStyle: string = typeof style === "string" ? style : "";
        return `${heightStyle} display: flex; flex-direction: column; min-height: 0; ${legacyStyle} ${scaleStyle} ${borderRadiusStyle} ${cellFlashStyle}`;
    });
    let layoutStyle: string = $derived.by(() => {
        const styleHeight: string =
            sizingMode === "fixed"
                ? typeof height === "number"
                    ? `${height}px`
                    : (height ?? "")
                : sizingMode === "fill"
                  ? typeof style === "object" && style.height !== undefined
                      ? cssStyleValue("height", style.height)
                      : "100%"
                  : "auto";
        const customStyle: string = typeof style === "object" ? styleObjectToCssText(style, true) : "";
        const fillStyles: string = sizingMode === "fill" ? "min-height: 0; flex: 1 1 0;" : "";
        return `${customStyle} height: ${styleHeight}; ${fillStyles} position: relative;`;
    });

    function mountSnippet<TParams>(target: HTMLElement, snippet: Snippet<[TParams]>, params: TParams): MountedSnippet<TParams> {
        let currentSnippet: Snippet<[TParams]> = snippet;
        let currentParams: TParams = params;
        const props: {
            version: number;
            getSnippet: () => Snippet<[TParams]>;
            getParams: () => TParams;
        } = $state({
            version: 0,
            getSnippet: () => currentSnippet,
            getParams: () => currentParams,
        });
        const component: Component<SnippetRendererProps<TParams>> = SnippetRenderer as Component<SnippetRendererProps<TParams>>;
        const instance: ReturnType<typeof mount> = mount(component, { target, props });
        let disposed: boolean = false;

        function update(nextSnippet: Snippet<[TParams]>, nextParams: TParams): void {
            currentSnippet = nextSnippet;
            currentParams = nextParams;
            props.version += 1;
        }

        function dispose(): void {
            if (disposed) return;
            disposed = true;
            activeSnippetDisposers.delete(dispose);
            void unmount(instance);
        }

        activeSnippetDisposers.add(dispose);
        return { update, dispose };
    }

    function isSnippet<TParams>(content: unknown): content is Snippet<[TParams]> {
        return typeof content === "function";
    }

    function rowParams(row: PooledRow<unknown>): RowRenderParams<T> {
        if (isGroupRow(row.data)) {
            return { id: row.rowId, index: row.index, rowType: "group", isCollapsedGroup: false };
        }

        const data: T = getLeafData(row.data) as T;
        return {
            id: row.rowId,
            index: row.index,
            rowType: "leaf",
            data,
            isCollapsedGroup: isRecord(row.data) && row.data.collapsedGroup !== undefined,
        };
    }

    function updateRowHoverClasses(rowIndex: number, hovered: boolean): void {
        if (!rootElement) return;
        for (const element of rootElement.querySelectorAll<HTMLElement>(`[data-row-index="${rowIndex}"]`)) {
            element.classList.toggle("omnigrid-row-hover", hovered);
        }
    }

    function setRowHover(row: PooledRow<unknown>, hovered: boolean, relatedTarget?: EventTarget | null): void {
        const rowIndex: number = row.index;
        const rowElements: HTMLElement[] = rootElement ? Array.from(rootElement.querySelectorAll<HTMLElement>(`[data-row-index="${rowIndex}"]`)) : [];
        if (
            !hovered &&
            relatedTarget instanceof Node &&
            rowElements.some((element: HTMLElement) => element === relatedTarget || element.contains(relatedTarget))
        ) {
            return;
        }

        updateRowHoverClasses(rowIndex, hovered);
        grid.rowHover({ ...rowParams(row), hovered });
    }

    function updateRowClasses(element: HTMLElement, row: PooledRow<unknown>): void {
        const hovered: boolean = element.matches(":hover") || element.classList.contains("omnigrid-row-hover");
        element.className = isGroupRow(row.data) ? "omnigrid-row omnigrid-row-group" : "omnigrid-row";
        const params: RowRenderParams<T> = rowParams(row);
        const rowClass: string | undefined = typeof options.rowClass === "function" ? options.rowClass(params) : options.rowClass;
        const dynamicRowClass: string | undefined = options.getRowClass?.(params);
        const ruleClasses: string[] = Object.entries(options.rowClassRules ?? {})
            .filter(([, predicate]) => predicate(params))
            .map(([className]) => className);
        const pluginClasses: string[] = (options.plugins ?? [])
            .map((plugin) => plugin.getRowClass?.(params))
            .filter((className): className is string => Boolean(className));
        for (const className of [rowClass, ...ruleClasses, dynamicRowClass, ...pluginClasses]) {
            if (className) element.classList.add(...className.split(/\s+/).filter(Boolean));
        }
        if (hovered) {
            element.classList.add("omnigrid-row-hover");
            updateRowHoverClasses(row.index, true);
        }
    }

    function cancelRowAnimation(element: HTMLDivElement): void {
        const animation: Animation | undefined = rowAnimations.get(element);
        if (!animation) return;
        rowAnimations.delete(element);
        animation.cancel();
    }

    function cancelRowAnimations(): void {
        const animations: Array<[HTMLDivElement, Animation]> = Array.from(rowAnimations.entries());
        rowAnimations.clear();
        for (const [_element, animation] of animations) animation.cancel();
    }

    function animateRowFrom(element: HTMLDivElement, previousOffsetY: number, currentOffsetY: number): void {
        cancelRowAnimation(element);
        const deltaY: number = previousOffsetY - currentOffsetY;
        if (Math.abs(deltaY) < 1 || typeof element.animate !== "function") return;

        const animation: Animation = element.animate([{ translate: `0px ${deltaY}px` }, { translate: "0px 0px" }], { duration: 180, easing: "ease-out" });
        rowAnimations.set(element, animation);
        const clearAnimation = (): void => {
            if (rowAnimations.get(element) === animation) rowAnimations.delete(element);
        };
        animation.onfinish = clearAnimation;
        animation.oncancel = clearAnimation;
    }

    function isScaleUpdatableSelectionPlugin(plugin: GridPlugin<T>): plugin is ScaleUpdatableSelectionPlugin<T> {
        return plugin.name === "@omnigrid/selection-plugin" && "updateOptions" in plugin && typeof plugin.updateOptions === "function";
    }

    function updateSelectionPluginScale(scale: number): void {
        const selectionColumnWidth: number = Math.round(40 * scale);
        for (const plugin of options.plugins ?? []) {
            if (isScaleUpdatableSelectionPlugin(plugin)) plugin.updateOptions({ selectionColumnWidth });
        }
    }

    function synchronizeCssScale(): void {
        if (!rootElement || options.scale !== undefined) return;

        const scaleValue: string =
            getComputedStyle(rootElement).getPropertyValue("--omnigrid-scale").trim() || rootElement.style.getPropertyValue("--omnigrid-scale").trim();
        if (!scaleValue) {
            if (lastCssScale === undefined) return;
            if (grid.getState().scale !== 1) grid.setMetrics({ scale: 1 });
            updateSelectionPluginScale(1);
            lastCssScale = undefined;
            lastCssScalePlugins = options.plugins;
            return;
        }

        const scale: number = Number.parseFloat(scaleValue);
        if (!Number.isFinite(scale) || scale <= 0) return;

        if (grid.getState().scale !== scale) grid.setMetrics({ scale });
        if (lastCssScale !== scale || lastCssScalePlugins !== options.plugins) {
            updateSelectionPluginScale(scale);
            lastCssScale = scale;
            lastCssScalePlugins = options.plugins;
        }
    }

    function isRecord(value: unknown): value is Record<string, unknown> {
        return typeof value === "object" && value !== null;
    }

    function isSlotNode<TValue>(value: unknown): value is SlotNodeContent<TValue> {
        return isRecord(value) && value.type === "node" && typeof value.tag === "string";
    }

    function getColumnTooltipOptions(columnId: string): CellTooltipOptions | undefined {
        const columns: GridState<T>["columns"] = grid.getState().columns;
        if (tooltipColumns !== columns) {
            tooltipColumns = columns;
            columnTooltipOptions.clear();
            for (const column of flattenColumns(columns)) {
                const tooltipColumn: SvelteColumnLeafDef<T> = column as SvelteColumnLeafDef<T>;
                if (tooltipColumn.cellTooltipRenderer !== undefined || tooltipColumn.cellTooltipClassName !== undefined) {
                    columnTooltipOptions.set(column.id, {
                        renderer: tooltipColumn.cellTooltipRenderer,
                        className: tooltipColumn.cellTooltipClassName,
                    });
                }
            }
        }
        return columnTooltipOptions.get(columnId);
    }

    function isColumnFiltered(column: ColumnLeafDef<T>): boolean {
        const entry = filterModelSnapshot[column.id] ?? (column.field ? filterModelSnapshot[String(column.field)] : undefined);
        return entry?.conditions.some(isActiveCondition) ?? false;
    }

    function isOverflowed(element: HTMLElement): boolean {
        if (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight) return true;
        if (getComputedStyle(element).textOverflow !== "ellipsis") return false;
        const range: Range = document.createRange();
        range.selectNodeContents(element);
        const textWidth: number = range.getBoundingClientRect().width;
        const containerWidth: number = element.getBoundingClientRect().width;
        return textWidth - containerWidth > 1;
    }

    function isGroupRow(value: unknown): value is GroupRowNode<T> {
        return (
            isRecord(value) &&
            value.type === "group" &&
            typeof value.id === "string" &&
            typeof value.key === "string" &&
            typeof value.field === "string" &&
            typeof value.level === "number" &&
            typeof value.expanded === "boolean" &&
            typeof value.childrenCount === "number" &&
            isRecord(value.aggregations)
        );
    }

    function getLeafData(value: unknown): unknown {
        if (isRecord(value) && value.type === "leaf" && "data" in value) return value.data;
        return value;
    }

    function getCachedRowSpans(viewport: ViewportData<T>, rowData: T, rowIndex: number): RowSpanLayouts {
        const revision: number = grid.getRevision();
        const sameWindow: boolean =
            spanCache.revision === revision &&
            spanCache.columns === viewport.leafColumns &&
            spanCache.offsets === viewport.columnOffsets &&
            spanCache.pinnedLeftColumns === viewport.pinnedLeftLeafColumns &&
            spanCache.pinnedLeftOffsets === viewport.pinnedLeftOffsets &&
            spanCache.pinnedRightColumns === viewport.pinnedRightLeafColumns &&
            spanCache.pinnedRightOffsets === viewport.pinnedRightOffsets;
        if (!sameWindow) {
            spanCache.revision = revision;
            spanCache.columns = viewport.leafColumns;
            spanCache.offsets = viewport.columnOffsets;
            spanCache.pinnedLeftColumns = viewport.pinnedLeftLeafColumns;
            spanCache.pinnedLeftOffsets = viewport.pinnedLeftOffsets;
            spanCache.pinnedRightColumns = viewport.pinnedRightLeafColumns;
            spanCache.pinnedRightOffsets = viewport.pinnedRightOffsets;
            spanCache.layouts.clear();
        }
        const cached: RowSpanLayouts | undefined = spanCache.layouts.get(rowIndex);
        if (cached) return cached;

        const resolve = (columns: ColumnLeafDef<T>[], offsets: ViewportData<T>["columnOffsets"]): RowSpanLayout | null => {
            if (!columns.some((column) => column.colSpan !== undefined)) return null;
            return grid.getRowSpans(rowData, rowIndex, columns, offsets);
        };
        const layouts: RowSpanLayouts = {
            central: resolve(viewport.leafColumns, viewport.columnOffsets),
            left: resolve(viewport.pinnedLeftLeafColumns, viewport.pinnedLeftOffsets),
            right: resolve(viewport.pinnedRightLeafColumns, viewport.pinnedRightOffsets),
        };
        spanCache.layouts.set(rowIndex, layouts);
        return layouts;
    }

    function sliceSpanLayoutForLayer(
        viewport: ViewportData<T>,
        layerColumns: ViewportData<T>["columns"],
        isCentral: boolean,
        layout: RowSpanLayout | null,
    ): RowSpanLayout | null {
        if (!layout) return null;
        const start: number = isCentral ? viewport.columnRange.start : 0;
        const spans: CellSpan[] = [];
        const widths: number[] = [];
        const offsets: number[] = [];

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
                let origin: number = globalIndex;
                while (origin > 0 && layout.spans[origin]?.covered) origin -= 1;
                const originCovered: boolean = layout.spans[origin]?.covered ?? true;
                if (!originCovered && origin < start) {
                    if (slot > 0 && layout.spans[globalIndex - 1]?.covered && globalIndex - 1 >= start) {
                        spans.push({ span: 1, covered: true });
                        widths.push(0);
                        offsets.push(leafOffset);
                        continue;
                    }
                    const originSpan: number = layout.spans[origin]?.span ?? 1;
                    const originEnd: number = origin + originSpan;
                    let remaining: number = 0;
                    let visibleSpan: number = 0;
                    for (let index: number = slot; index < layerColumns.length; index += 1) {
                        const columnIndex: number = start + index;
                        if (columnIndex >= originEnd) break;
                        remaining += layerColumns[index]?.width ?? 0;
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
            let clipped: number = 0;
            let visibleSpan: number = 0;
            for (let index: number = 0; index < cell.span && slot + index < layerColumns.length; index += 1) {
                clipped += layerColumns[slot + index]?.width ?? 0;
                visibleSpan += 1;
            }
            spans.push({ span: Math.max(1, visibleSpan), covered: false });
            widths.push(clipped);
            offsets.push(leafOffset);
        }
        return { spans, widths, offsets };
    }

    function getLayerSpanLayout(viewport: ViewportData<T>, rowData: unknown, rowIndex: number, layer: PoolLayer<T>): RowSpanLayout | null {
        const rowSpans: RowSpanLayouts = getCachedRowSpans(viewport, getLeafData(rowData) as T, rowIndex);
        const isLeftLayer: boolean = layer === layers.left;
        const isRightLayer: boolean = layer === layers.right;
        const fullLayout: RowSpanLayout | null = isLeftLayer ? rowSpans.left : isRightLayer ? rowSpans.right : rowSpans.central;
        return sliceSpanLayoutForLayer(viewport, layer.columns, !isLeftLayer && !isRightLayer, fullLayout);
    }

    function cssPropertyName(property: string): string {
        return property.replace(/[A-Z]/g, (character: string) => `-${character.toLowerCase()}`);
    }

    const UNITLESS_STYLE_PROPERTIES: ReadonlySet<string> = new Set([
        "animationIterationCount",
        "aspectRatio",
        "borderImageOutset",
        "borderImageSlice",
        "borderImageWidth",
        "boxFlex",
        "boxFlexGroup",
        "boxOrdinalGroup",
        "columnCount",
        "columns",
        "flex",
        "flexGrow",
        "flexPositive",
        "flexShrink",
        "flexNegative",
        "flexOrder",
        "fontWeight",
        "gridArea",
        "gridColumn",
        "gridColumnEnd",
        "gridColumnSpan",
        "gridColumnStart",
        "gridRow",
        "gridRowEnd",
        "gridRowSpan",
        "gridRowStart",
        "lineClamp",
        "lineHeight",
        "opacity",
        "order",
        "orphans",
        "scale",
        "tabSize",
        "widows",
        "zIndex",
        "zoom",
        "fillOpacity",
        "floodOpacity",
        "stopOpacity",
        "strokeDasharray",
        "strokeDashoffset",
        "strokeMiterlimit",
        "strokeOpacity",
        "strokeWidth",
    ]);

    function cssStyleValue(property: string, value: string | number): string {
        if (typeof value === "string" || value === 0 || property.startsWith("--")) return String(value);
        const unprefixedProperty: string = property.replace(/^(Webkit|Moz|ms|O)(?=[A-Z])/, "");
        const normalizedProperty: string = unprefixedProperty.length > 0 ? unprefixedProperty[0]!.toLowerCase() + unprefixedProperty.slice(1) : property;
        return UNITLESS_STYLE_PROPERTIES.has(property) || UNITLESS_STYLE_PROPERTIES.has(normalizedProperty) ? String(value) : `${value}px`;
    }

    function styleObjectToCssText(styleObject: object, omitHeight: boolean): string {
        const declarations: string[] = [];
        for (const [property, value] of Object.entries(styleObject)) {
            if ((typeof value !== "string" && typeof value !== "number") || (omitHeight && property === "height")) continue;
            declarations.push(`${cssPropertyName(property)}: ${cssStyleValue(property, value)};`);
        }
        return declarations.join(" ");
    }

    function applyStyles(element: HTMLElement, styles: RowStyle | undefined): string[] {
        const appliedKeys: string[] = [];
        if (!styles) return appliedKeys;
        for (const [property, value] of Object.entries(styles)) {
            if (value === undefined) continue;
            const cssProperty: string = cssPropertyName(property);
            element.style.setProperty(cssProperty, String(value));
            appliedKeys.push(cssProperty);
        }
        return appliedKeys;
    }

    function setContent(element: HTMLElement, content: unknown): void {
        element.replaceChildren();
        if (content === null || content === undefined || content === false || content === true) return;

        if (typeof content === "string" || typeof content === "number") {
            element.textContent = String(content);
            return;
        }
        if (typeof Node !== "undefined" && content instanceof Node) {
            element.appendChild(content);
            return;
        }
        const checkboxControl: Node | null = materializeCheckboxControl(content);
        if (checkboxControl) {
            element.appendChild(checkboxControl);
            return;
        }

        throw new TypeError("The Svelte adapter supports scalar cell content, DOM Nodes, checkbox controls, and Svelte snippet renderers.");
    }

    function renderIcon(icon: SlotNodeContent<T>): Element {
        if (icon.type !== "node") {
            throw new TypeError("The Svelte adapter can only render DOM icons.");
        }
        const element: Element = document.createElementNS("http://www.w3.org/2000/svg", icon.tag);
        for (const [name, value] of Object.entries(icon.attrs ?? {})) {
            if (value !== undefined) element.setAttribute(name, String(value));
        }
        for (const child of icon.children ?? []) {
            if (isSlotNode<T>(child)) {
                element.appendChild(renderIcon(child));
            } else if (typeof child === "string" || typeof child === "number") {
                element.appendChild(document.createTextNode(String(child)));
            } else if (typeof Node !== "undefined" && child instanceof Node) {
                element.appendChild(child);
            }
        }
        return element;
    }

    function getGroupColumnRole(column: ColumnLeafDef<T>, groupBy: string[], mode: "single" | "perLevel"): { isGroupColumn: boolean; level: number | null } {
        const matches = (field: string): boolean => column.id === field || column.field === field;
        if (groupBy.length === 0) return { isGroupColumn: false, level: null };
        if (mode === "single") {
            return matches(groupBy[0] ?? "") ? { isGroupColumn: true, level: null } : { isGroupColumn: false, level: null };
        }
        for (let level: number = 0; level < groupBy.length; level += 1) {
            if (matches(groupBy[level] ?? "")) return { isGroupColumn: true, level };
        }
        return { isGroupColumn: false, level: null };
    }

    function createGroupCellContent(node: GroupRowNode<T>, column: ColumnLeafDef<T>): HTMLElement | undefined {
        const state: GridState<T> = grid.getState();
        const groupBy: string[] = state.groupBy ?? [];
        const mode: "single" | "perLevel" = state.groupColumnMode ?? "single";
        const role = getGroupColumnRole(column, groupBy, mode);
        if (role.isGroupColumn) {
            if (mode === "perLevel" && role.level !== node.level) return document.createElement("span");
            const content: HTMLSpanElement = document.createElement("span");
            content.className = "omnigrid-group-cell-content";
            content.style.paddingLeft = mode === "single" ? `${node.level * 20}px` : "0";
            const toggle: HTMLButtonElement = document.createElement("button");
            toggle.type = "button";
            toggle.className = "omnigrid-icon-button";
            toggle.dataset.omnigridGroupToggle = "";
            toggle.setAttribute("aria-label", `${node.expanded ? "Collapse" : "Expand"} ${String(node.key)} group`);
            toggle.setAttribute("aria-expanded", String(node.expanded));
            toggle.addEventListener("click", (event: MouseEvent) => {
                event.stopPropagation();
                toggleGroup(node.id);
            });
            toggle.appendChild(renderIcon(grid.icons.get(node.expanded ? "chevron-down" : "chevron-right")));
            content.appendChild(toggle);
            const label: HTMLSpanElement = document.createElement("span");
            label.className = "omnigrid-group-cell-label omnigrid-cell-truncated";
            label.textContent = node.key;
            content.appendChild(label);
            if (state.showChildCount !== false) {
                const count: HTMLSpanElement = document.createElement("span");
                count.className = "omnigrid-group-cell-count";
                count.textContent = `(${node.childrenCount})`;
                content.appendChild(count);
            }
            return content;
        }
        return undefined;
    }

    function toggleGroup(groupId: string): void {
        const method: unknown = grid.methods.toggleGroup;
        if (typeof method !== "function") {
            throw new Error("Cannot toggle group: the grid does not expose a group toggle method.");
        }
        method.call(grid, groupId);
    }

    function getOverlayScope(overlay: OverlayState): OverlayScope | undefined {
        if (overlay.type === null) return undefined;
        return overlay.scope ?? (overlay.type === "error" ? "full" : "bodyOnly");
    }

    function extractOverlayMessage(payload: unknown, fallback: string): string {
        if (typeof payload === "string") return payload;
        if (payload instanceof Error) return payload.message;
        if (isRecord(payload) && "message" in payload) return String(payload.message);
        return fallback;
    }

    function callOverlayRenderer(renderer: SvelteOverlayRenderer<T>, params: OverlayComponentProps<T>): unknown {
        if (renderer.length >= 2) {
            const legacyRenderer: (payload: unknown, state: GridState<T>) => unknown = renderer as (payload: unknown, state: GridState<T>) => unknown;
            return legacyRenderer(params.payload, params.state);
        }
        const propsRenderer: (params: OverlayComponentProps<T>) => unknown = renderer as (params: OverlayComponentProps<T>) => unknown;
        return propsRenderer(params);
    }

    function createOverlayIcon(type: OverlayType): SVGSVGElement | null {
        const svg: SVGSVGElement = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("class", "omnigrid-overlay-icon");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");

        const elements: Array<{ tag: string; attributes: Record<string, string> }> =
            type === "noRows"
                ? [
                      { tag: "path", attributes: { d: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" } },
                      { tag: "polyline", attributes: { points: "14 2 14 8 20 8" } },
                      { tag: "line", attributes: { x1: "8", y1: "13", x2: "16", y2: "13" } },
                      { tag: "line", attributes: { x1: "8", y1: "17", x2: "16", y2: "17" } },
                  ]
                : type === "noMatchingRows"
                  ? [
                        { tag: "circle", attributes: { cx: "11", cy: "11", r: "8" } },
                        { tag: "line", attributes: { x1: "21", y1: "21", x2: "15.657", y2: "15.657" } },
                        { tag: "circle", attributes: { cx: "11", cy: "11", r: "1" } },
                        { tag: "line", attributes: { x1: "8", y1: "8", x2: "8.5", y2: "8.5" } },
                    ]
                  : type === "error"
                    ? [
                          { tag: "circle", attributes: { cx: "12", cy: "12", r: "10" } },
                          { tag: "line", attributes: { x1: "15", y1: "9", x2: "9", y2: "15" } },
                          { tag: "line", attributes: { x1: "9", y1: "9", x2: "15", y2: "15" } },
                      ]
                    : [];
        if (elements.length === 0) return null;
        for (const definition of elements) {
            const element: Element = document.createElementNS("http://www.w3.org/2000/svg", definition.tag);
            for (const [name, value] of Object.entries(definition.attributes)) element.setAttribute(name, value);
            svg.appendChild(element);
        }
        return svg;
    }

    function createDefaultOverlayContent(overlay: OverlayState): HTMLElement | null {
        if (overlay.type === null || overlay.type === "custom") return null;
        const content: HTMLDivElement = document.createElement("div");
        content.className = "omnigrid-overlay-content";

        if (overlay.type === "loading") {
            const spinner: HTMLDivElement = document.createElement("div");
            spinner.className = "omnigrid-overlay-spinner";
            spinner.setAttribute("aria-label", "Loading");
            content.appendChild(spinner);
        } else {
            const icon: SVGSVGElement | null = createOverlayIcon(overlay.type);
            if (icon) content.appendChild(icon);
        }

        const fallback: string =
            overlay.type === "loading"
                ? "Loading…"
                : overlay.type === "noRows"
                  ? "No data to display"
                  : overlay.type === "noMatchingRows"
                    ? "No matching rows found"
                    : "An error occurred";
        const label: HTMLSpanElement = document.createElement("span");
        label.className = "omnigrid-overlay-text";
        label.textContent = overlay.message ?? extractOverlayMessage(overlay.payload, fallback);
        if (overlay.type === "error") label.setAttribute("role", "alert");
        content.appendChild(label);
        return content;
    }

    function resolveOverlayContent(overlay: OverlayState, state: GridState<T>): unknown {
        if (overlay.type === null) return null;
        const params: OverlayComponentProps<T> = {
            type: overlay.type,
            message: overlay.message,
            payload: overlay.payload,
            state,
        };
        if (typeof overlay.component === "function") {
            return callOverlayRenderer(overlay.component as SvelteOverlayRenderer<T>, params);
        }
        if (overlay.component !== undefined && typeof overlay.component !== "string") {
            throw new TypeError("Svelte overlay components must be renderer callbacks or string keys.");
        }
        const rendererKey: string = typeof overlay.component === "string" ? overlay.component : overlay.type;
        const renderer = options.overlayComponents?.[rendererKey] ?? options.overlayComponents?.[overlay.type];
        if (renderer) {
            return callOverlayRenderer(renderer, params);
        }
        if (overlay.component !== undefined) return overlay.payload;
        return createDefaultOverlayContent(overlay);
    }

    function disposeOverlaySnippet(): void {
        activeOverlaySnippet?.dispose();
        activeOverlaySnippet = null;
        activeOverlaySnippetDefinition = null;
        activeOverlayTarget = null;
    }

    function syncOverlay(overlay: OverlayState, headerHeight: number, scrollbarWidth: number): void {
        const scope: OverlayScope | undefined = getOverlayScope(overlay);
        const isBodyOverlay: boolean = overlay.type !== null && scope === "bodyOnly";
        const isFullOverlay: boolean = overlay.type !== null && scope === "full";
        bodyOverlay.style.display = isBodyOverlay ? "flex" : "none";
        bodyOverlay.style.left = "0";
        bodyOverlay.style.right = `${scrollbarWidth}px`;
        bodyOverlay.style.top = `${headerHeight}px`;
        bodyOverlay.style.bottom = "0";
        bodyOverlay.style.position = "absolute";
        bodyOverlay.style.pointerEvents = "auto";
        bodyOverlay.style.zIndex = "4";
        fullOverlay.style.display = isFullOverlay ? "flex" : "none";

        if (overlay.type === null) {
            disposeOverlaySnippet();
            activeOverlayState = null;
            activeOverlayGridState = null;
            activeOverlayRenderers = undefined;
            bodyOverlay.replaceChildren();
            fullOverlay.replaceChildren();
            return;
        }

        const target: HTMLDivElement = isFullOverlay ? fullOverlay : bodyOverlay;
        const state: GridState<T> = grid.getState();
        if (
            activeOverlayTarget === target &&
            activeOverlayState === overlay &&
            activeOverlayGridState === state &&
            activeOverlayRenderers === options.overlayComponents
        ) {
            return;
        }
        if (activeOverlayTarget !== target) {
            const previousTarget: HTMLDivElement | null = activeOverlayTarget;
            disposeOverlaySnippet();
            previousTarget?.replaceChildren();
        }
        const rendered: unknown = resolveOverlayContent(overlay, state);
        if (isSnippet<OverlayComponentProps<T>>(rendered)) {
            const params: OverlayComponentProps<T> = {
                type: overlay.type,
                message: overlay.message,
                payload: overlay.payload,
                state,
            };
            if (activeOverlaySnippet && activeOverlayTarget === target && activeOverlaySnippetDefinition === rendered) {
                activeOverlaySnippet.update(rendered, params);
            } else {
                disposeOverlaySnippet();
                target.replaceChildren();
                activeOverlaySnippet = mountSnippet(target, rendered, params);
                activeOverlaySnippetDefinition = rendered;
                activeOverlayTarget = target;
            }
        } else {
            disposeOverlaySnippet();
            setContent(target, rendered);
            activeOverlayTarget = target;
        }
        activeOverlayState = overlay;
        activeOverlayGridState = state;
        activeOverlayRenderers = options.overlayComponents;
    }

    function hasSlotContent(content: unknown): boolean {
        if (content === null || content === undefined || typeof content === "boolean" || content === "") return false;
        if (Array.isArray(content)) return content.some((child) => hasSlotContent(child));
        return true;
    }

    function mountSlotSnippet<TParams>(target: HTMLElement, snippet: Snippet<[TParams]>, params: TParams): void {
        const mountedSnippet: MountedSnippet<TParams> = mountSnippet(target, snippet, params);
        const dispose: () => void = () => {
            mountedSnippet.dispose();
            slotSnippetDisposers.delete(dispose);
        };
        slotSnippetDisposers.add(dispose);
    }

    function registerSlotControlCleanup(dispose: () => void): void {
        slotControlDisposers.add(dispose);
    }

    function mountHeaderExtensionSnippet<TParams>(target: HTMLElement, snippet: Snippet<[TParams]>, params: TParams): void {
        const mountedSnippet: MountedSnippet<TParams> = mountSnippet(target, snippet, params);
        headerExtensionSnippetDisposers.add(() => mountedSnippet.dispose());
    }

    function registerHeaderExtensionControlCleanup(dispose: () => void): void {
        headerExtensionControlDisposers.add(dispose);
    }

    function renderSlotMount(mount: SlotMount<T>, context: SlotRenderContext<T>, target: HTMLElement): boolean {
        const provided: unknown = typeof mount.content === "function" ? mount.content(context) : mount.content;
        let content: unknown = provided;
        let componentParams: SvelteSlotComponentParams<T> | undefined;
        let contextParams: SlotRenderContext<T> | undefined = context;
        if (isRecord(provided) && provided.type === "component" && typeof provided.kind === "string") {
            const renderer: SvelteSlotComponentRegistry<T>[string] | undefined = options.slotComponents?.[provided.kind];
            if (renderer) {
                componentParams = { payload: provided.payload, context };
                contextParams = undefined;
                content = renderer(provided.payload, context);
            } else {
                content = provided.payload;
            }
        }
        if (!hasSlotContent(content)) return false;
        if (isSnippet<SvelteSlotComponentParams<T>>(content) && componentParams) {
            mountSlotSnippet(target, content, componentParams);
            return true;
        }
        if (isSnippet<SlotRenderContext<T>>(content) && contextParams) {
            mountSlotSnippet(target, content, contextParams);
            return true;
        }
        const node: Node | null = materializeSlotContent(
            content,
            context,
            grid,
            options.slotComponents ?? {},
            options.controlRenderers,
            mountSlotSnippet,
            undefined,
            registerSlotControlCleanup,
        );
        if (node) target.appendChild(node);
        return node !== null;
    }

    function syncSlot(
        slot: Exclude<SlotName, "down">,
        target: HTMLDivElement,
        headerHeight: number,
        scrollbarWidth: number,
        horizontalScrollbarHeight: number,
    ): void {
        const mounts: SlotMount<T>[] = grid.getSlotMounts(slot);
        target.replaceChildren();
        target.className = `omnigrid-slot omnigrid-slot-${slot}`;
        if (slot === "bodyTop") {
            target.style.top = `${headerHeight}px`;
            target.style.right = `${scrollbarWidth}px`;
            target.style.zIndex = "5";
        } else if (slot === "bodyBottom") {
            target.style.bottom = `${horizontalScrollbarHeight}px`;
            target.style.right = `${scrollbarWidth}px`;
            target.style.zIndex = "5";
        } else {
            target.style.removeProperty("top");
            target.style.removeProperty("right");
            target.style.removeProperty("bottom");
            target.style.removeProperty("z-index");
        }

        const context: SlotRenderContext<T> = { api: grid, state: grid.getState(), slot };
        const positions: SlotPosition[] = ["start", "center", "end"];
        for (const position of positions) {
            const groupMounts: SlotMount<T>[] = mounts.filter((item) => item.position === position);
            if (groupMounts.length === 0) continue;
            const group: HTMLDivElement = document.createElement("div");
            group.className = `omnigrid-slot-item-group omnigrid-slot-pos-${position}`;
            for (const mount of groupMounts) {
                const item: HTMLDivElement = document.createElement("div");
                item.className = "omnigrid-slot-item";
                item.dataset.slotMountId = mount.id;
                if (renderSlotMount(mount, context, item)) group.appendChild(item);
            }
            if (group.childElementCount > 0) target.appendChild(group);
        }
        target.style.display = target.childElementCount > 0 ? "flex" : "none";
    }

    function syncSlots(): void {
        if (!mounted || !topSlot || !bottomSlot || !leftSlot || !rightSlot || !bodyTopSlot || !bodyBottomSlot) return;
        const active: Element | null = document.activeElement;
        const activeControlId: string | undefined = active instanceof HTMLElement ? active.dataset.omnigridControlId : undefined;
        const selectionStart: number | null =
            active instanceof HTMLInputElement && (active.type === "text" || active.type === "search") ? active.selectionStart : null;
        const selectionEnd: number | null =
            active instanceof HTMLInputElement && (active.type === "text" || active.type === "search") ? active.selectionEnd : null;
        for (const dispose of slotSnippetDisposers) dispose();
        slotSnippetDisposers.clear();
        for (const dispose of slotControlDisposers) dispose();
        slotControlDisposers.clear();

        const overlay: OverlayState = grid.getState().overlay;
        const scrollbarWidth: number = overlay.type !== null ? 0 : Math.max(0, verticalViewport.offsetWidth - verticalViewport.clientWidth);
        const horizontalScrollbarHeight: number = Math.max(
            0,
            horizontalViewport.offsetHeight - horizontalViewport.clientHeight - horizontalViewport.clientTop * 2,
        );
        const headerHeight: number = grid.getState().headerRowHeight * (grid.getViewportData().headerRowCount + 1);
        const targets: Array<{ slot: Exclude<SlotName, "down">; element: HTMLDivElement }> = [
            { slot: "top", element: topSlot },
            { slot: "left", element: leftSlot },
            { slot: "right", element: rightSlot },
            { slot: "bodyTop", element: bodyTopSlot },
            { slot: "bodyBottom", element: bodyBottomSlot },
            { slot: "bottom", element: bottomSlot },
        ];
        for (const entry of targets) syncSlot(entry.slot, entry.element, headerHeight, scrollbarWidth, horizontalScrollbarHeight);

        if (activeControlId) {
            const controls: HTMLElement[] = targets.flatMap((entry) => Array.from(entry.element.querySelectorAll<HTMLElement>("[data-omnigrid-control-id]")));
            const restored: HTMLElement | undefined = controls.find((element) => element.dataset.omnigridControlId === activeControlId);
            if (restored) {
                restored.focus({ preventScroll: true });
                if (
                    restored instanceof HTMLInputElement &&
                    selectionStart !== null &&
                    selectionEnd !== null &&
                    (restored.type === "text" || restored.type === "search")
                ) {
                    restored.setSelectionRange(selectionStart, selectionEnd);
                }
            }
        }
    }

    function resolveCellContent(row: PooledRow<unknown>, column: ColumnLeafDef<T>): ResolvedCellContent<T> {
        if (isGroupRow(row.data)) {
            const groupBy: string[] = grid.getState().groupBy ?? [];
            const mode: "single" | "perLevel" = grid.getState().groupColumnMode ?? "single";
            const role = getGroupColumnRole(column, groupBy, mode);
            const groupRowLevel: number = row.data.totalKind === "grand" ? 0 : row.data.level;
            if (role.isGroupColumn && mode === "perLevel" && role.level !== groupRowLevel) {
                return { content: "" };
            }
            const groupParams: GroupRowRenderParams<T> = {
                node: row.data,
                column,
                id: row.rowId,
                index: row.index,
                api: grid,
                state: grid.getState(),
            };
            if (role.isGroupColumn) {
                if (row.data.totalKind) {
                    return {
                        content: row.data.totalLabel ?? row.data.key,
                        paddingLeft: row.data.totalKind === "group" && mode === "single" ? row.data.level * 20 : 0,
                    };
                }
                const groupRowRenderer = grid.getState().groupRowRenderer;
                if (groupRowRenderer) return { content: groupRowRenderer(groupParams), groupParams };
                return { content: createGroupCellContent(row.data, column) ?? "" };
            }
            if (row.data.suppressAggregations) return { content: "" };
            const value: unknown = row.data.aggregations[column.id];
            const svelteColumn: SvelteColumnLeafDef<T> = column as SvelteColumnLeafDef<T>;
            if (row.data.totalKind && svelteColumn.totalCellRenderer) {
                const totalParams: SvelteTotalCellRenderParams<T> = {
                    value,
                    column: svelteColumn,
                    id: row.rowId,
                    index: row.index,
                    row: row.data,
                    totalKind: row.data.totalKind,
                };
                return { content: svelteColumn.totalCellRenderer(totalParams), totalParams };
            }
            if (row.data.totalKind && svelteColumn.cellRenderer) {
                const params: CellRenderParams<T> = {
                    id: row.rowId,
                    index: row.index,
                    data: undefined as T,
                    column,
                    value,
                };
                return { content: svelteColumn.cellRenderer(params), params };
            }
            return { content: column.valueFormatter ? column.valueFormatter(value) : String(value ?? "") };
        }

        const data: T = getLeafData(row.data) as T;
        const groupBy: string[] = grid.getState().groupBy ?? [];
        const mode: "single" | "perLevel" = grid.getState().groupColumnMode ?? "single";
        const collapsedGroup: unknown = isRecord(row.data) ? row.data.collapsedGroup : undefined;
        const collapsedGroupRecord: Record<string, unknown> | undefined = isRecord(collapsedGroup) ? collapsedGroup : undefined;
        const collapsedLevel: number | undefined = typeof collapsedGroupRecord?.level === "number" ? collapsedGroupRecord.level : undefined;
        const rowLevel: number | undefined = isRecord(row.data) && typeof row.data.level === "number" ? row.data.level : undefined;
        const collapsedField: string | undefined = typeof collapsedGroupRecord?.field === "string" ? collapsedGroupRecord.field : undefined;
        const collapsedKey: string | undefined = typeof collapsedGroupRecord?.key === "string" ? collapsedGroupRecord.key : undefined;
        const isCollapsedGroupValue: boolean =
            collapsedField !== undefined &&
            collapsedKey !== undefined &&
            (mode === "single" ? getGroupColumnRole(column, groupBy, mode).isGroupColumn : column.id === collapsedField || column.field === collapsedField);
        const value: unknown = isCollapsedGroupValue ? collapsedKey : getCellValue(data, column);
        if (!isCollapsedGroupValue && groupBy.length > 0) {
            const role = getGroupColumnRole(column, groupBy, mode);
            const isGroupedField: boolean = groupBy.some((field) => column.id === field || column.field === field);
            if (mode === "single" && (role.isGroupColumn || isGroupedField)) {
                const placeholder: HTMLSpanElement = document.createElement("span");
                if (role.isGroupColumn) placeholder.style.paddingLeft = `${(collapsedLevel ?? rowLevel ?? 0) * 20}px`;
                return { content: placeholder };
            }
            if (mode === "perLevel" && role.isGroupColumn) return { content: "" };
        }
        const params: CellRenderParams<T> = {
            id: row.rowId,
            index: row.index,
            data,
            column,
            value,
        };
        if (column.cellRenderer) {
            const paddingLeft: number = isCollapsedGroupValue && mode === "single" ? (collapsedLevel ?? 0) * 20 : 0;
            return { content: column.cellRenderer(params), params, paddingLeft };
        }
        const paddingLeft: number = isCollapsedGroupValue && mode === "single" ? (collapsedLevel ?? 0) * 20 : 0;
        if (column.valueFormatter) return { content: column.valueFormatter(value), params, paddingLeft };
        if (value === null || value === undefined) return { content: "", params, paddingLeft };
        if (typeof value === "object" && !(value instanceof Date)) return { content: String(value), params, paddingLeft };
        return { content: value instanceof Date ? value.toLocaleString() : String(value), params, paddingLeft };
    }

    function applyCellWrapStyles(cell: HTMLDivElement, content: HTMLDivElement, column: ColumnLeafDef<T>): void {
        const flushLayout: boolean = column.cellLayout === "flush";
        if (flushLayout) cell.style.padding = "0";
        content.style.alignItems = flushLayout ? "center" : "";
        content.style.minWidth = "0";
        content.style.maxWidth = "100%";
        content.style.width = flushLayout ? "100%" : "";
        content.style.textAlign = flushLayout ? (column.align ?? "left") : "";
        content.style.justifyContent = flushLayout ? (column.align === "center" ? "center" : column.align === "right" ? "flex-end" : "flex-start") : "";
        content.style.overflow = "hidden";

        if (column.wrapText) {
            cell.style.height = "auto";
            cell.style.minHeight = "100%";
            cell.style.whiteSpace = "normal";
            cell.style.wordBreak = "break-word";
            cell.style.overflow = "visible";
            cell.style.textOverflow = "clip";
            cell.style.paddingBlock = flushLayout ? "0" : "calc(4px * var(--omnigrid-scale, 1))";
            cell.style.alignItems = "flex-start";
            content.style.alignSelf = "";
            content.style.flex = "";
            content.style.height = "";
            content.style.whiteSpace = "normal";
            content.style.wordBreak = "break-word";
            content.style.textOverflow = "clip";
            const maxLines: number | undefined = column.maxLines;
            if (maxLines !== undefined && Number.isFinite(maxLines) && Math.floor(maxLines) >= 1) {
                content.style.display = "-webkit-box";
                content.style.setProperty("-webkit-box-orient", "vertical");
                content.style.setProperty("-webkit-line-clamp", String(Math.floor(maxLines)));
            } else {
                content.style.display = "";
                content.style.removeProperty("-webkit-box-orient");
                content.style.removeProperty("-webkit-line-clamp");
            }

            return;
        }

        cell.style.height = "100%";
        cell.style.minHeight = "";
        cell.style.whiteSpace = "nowrap";
        cell.style.wordBreak = "";
        cell.style.overflow = "hidden";
        cell.style.textOverflow = "ellipsis";
        cell.style.paddingBlock = flushLayout ? "0" : "";
        cell.style.alignItems = "";
        content.style.alignSelf = flushLayout ? "stretch" : "";
        content.style.display = flushLayout ? "flex" : "";
        content.style.flex = flushLayout ? "1 1 auto" : "";
        content.style.height = flushLayout ? "100%" : "";
        content.style.whiteSpace = "nowrap";
        content.style.wordBreak = "";
        content.style.textOverflow = "ellipsis";
        if (!flushLayout) content.style.display = "";
        content.style.removeProperty("-webkit-box-orient");
        content.style.removeProperty("-webkit-line-clamp");
    }

    function disposeCellEditor(pooledCell: PooledCell<T>): void {
        hideValidationTooltip?.(pooledCell.content);
        pooledCell.editorSnippet?.dispose();
        pooledCell.editorSnippet = null;
        for (const cleanup of pooledCell.editorCleanups) cleanup();
        pooledCell.editorCleanups.clear();
        pooledCell.editorNode = null;
        pooledCell.editorType = null;
        pooledCell.editorDraftValue = undefined;
        pooledCell.editorError = undefined;
        pooledCell.content.classList.remove("omnigrid-cell-editor-host");
        pooledCell.content.removeAttribute("aria-invalid");
        pooledCell.content.removeAttribute("title");
    }

    function renderPooledCellContent(pooledCell: PooledCell<T>, row: PooledRow<unknown>, column: ColumnLeafDef<T>): void {
        const editingCell: GridState<T>["editingCell"] = grid.getState().editingCell;
        if (editingCell?.rowId === row.rowId && editingCell.columnId === column.id && !isGroupRow(row.data)) {
            const descriptor: UIControlDescriptor = createCellEditorDescriptor(
                column,
                row.rowId,
                editingCell,
                (nextValue: unknown): void => {
                    grid.updateDraft(nextValue);
                },
                (): void => {
                    grid.commitEdit();
                },
            );
            const editorType: CellEditorType = getCellEditorType(column, editingCell.initialValue);
            const customRenderer = options.controlRenderers?.[descriptor.type];
            const typeChanged: boolean = pooledCell.editorType !== editorType;
            if (typeChanged) {
                disposeCellEditor(pooledCell);
                pooledCell.snippet?.dispose();
                pooledCell.snippet = null;
                pooledCell.groupSnippet?.dispose();
                pooledCell.groupSnippet = null;
                pooledCell.totalSnippet?.dispose();
                pooledCell.totalSnippet = null;
            }
            if (customRenderer) {
                const params: SvelteControlRendererParams = {
                    descriptor,
                    resolveIcon: (name: string): Node | null => resolveControlIcon(grid, name),
                };
                const rendered: unknown = customRenderer(params);
                if (isSnippet<SvelteControlRendererParams>(rendered)) {
                    if (pooledCell.editorSnippet) {
                        pooledCell.editorSnippet.update(rendered, params);
                    } else {
                        const wrapper: HTMLDivElement = document.createElement("div");
                        wrapper.style.display = "contents";
                        wrapper.dataset.omnigridControlId = descriptor.id;
                        pooledCell.content.replaceChildren(wrapper);
                        pooledCell.editorSnippet = mountSnippet(wrapper, rendered, params);
                        pooledCell.editorNode = wrapper;
                        wrapper.querySelector<HTMLElement>("input, button, select, textarea")?.focus();
                    }
                } else {
                    const needsReplace: boolean =
                        !pooledCell.editorNode ||
                        pooledCell.editorSnippet !== null ||
                        !Object.is(pooledCell.editorDraftValue, editingCell.draftValue) ||
                        pooledCell.editorError !== editingCell.error;
                    if (needsReplace) {
                        disposeCellEditor(pooledCell);
                        const context: SlotRenderContext<T> = { api: grid, state: grid.getState() };
                        const node: Node | null = materializeSlotContent(
                            rendered,
                            context,
                            grid,
                            options.slotComponents ?? {},
                            undefined,
                            undefined,
                            undefined,
                            (cleanup: () => void): void => {
                                pooledCell.editorCleanups.add(cleanup);
                            },
                        );
                        if (!node) throw new TypeError("A custom Svelte cell editor must render a control.");
                        pooledCell.content.replaceChildren(node);
                        pooledCell.editorNode = node;
                        const focusTarget: HTMLElement | null =
                            node instanceof HTMLElement ? node.querySelector<HTMLElement>("input, button, select, textarea") : null;
                        focusTarget?.focus();
                    }
                }
            } else {
                const draftChanged: boolean = !Object.is(pooledCell.editorDraftValue, editingCell.draftValue);
                const needsReplace: boolean =
                    !pooledCell.editorNode || pooledCell.editorSnippet !== null || (draftChanged && (editorType === "date" || editorType === "select"));
                if (needsReplace) {
                    disposeCellEditor(pooledCell);
                    const context: SlotRenderContext<T> = { api: grid, state: grid.getState() };
                    const node: Node | null = materializeSlotContent(
                        descriptor,
                        context,
                        grid,
                        {},
                        undefined,
                        undefined,
                        undefined,
                        (cleanup: () => void): void => {
                            pooledCell.editorCleanups.add(cleanup);
                        },
                    );
                    if (!node) throw new TypeError("The Svelte adapter could not render a built-in cell editor.");
                    pooledCell.content.replaceChildren(node);
                    pooledCell.editorNode = node;
                    const focusTarget: HTMLElement | null =
                        node instanceof HTMLElement ? node.querySelector<HTMLElement>("input, button, select, textarea") : null;
                    focusTarget?.focus();
                } else {
                    const input: HTMLInputElement | null = pooledCell.content.querySelector("input");
                    const control: HTMLElement | null = pooledCell.content.querySelector("input, button, select, textarea");
                    if (input && (editorType === "text" || editorType === "number")) {
                        const inputValue: string = String(editingCell.draftValue ?? "");
                        if (input.value !== inputValue) input.value = inputValue;
                    } else if (input && editorType === "checkbox") {
                        const checked: boolean = Boolean(editingCell.draftValue);
                        if (input.checked !== checked) input.checked = checked;
                    }
                    if (editingCell.error !== undefined) control?.setAttribute("aria-invalid", "true");
                    else control?.removeAttribute("aria-invalid");
                }
            }
            pooledCell.content.classList.add("omnigrid-cell-editor-host");
            if (editingCell.error !== undefined) {
                pooledCell.content.setAttribute("aria-invalid", "true");
                showValidationTooltip?.(pooledCell.content, editingCell.error);
            } else {
                pooledCell.content.removeAttribute("aria-invalid");
                hideValidationTooltip?.(pooledCell.content);
            }
            pooledCell.editorType = editorType;
            pooledCell.editorDraftValue = editingCell.draftValue;
            pooledCell.editorError = editingCell.error;
            return;
        }
        disposeCellEditor(pooledCell);
        const resolvedContent: ResolvedCellContent<T> = resolveCellContent(row, column);
        pooledCell.content.style.paddingLeft = `${resolvedContent.paddingLeft ?? 0}px`;
        if (isSnippet<SvelteTotalCellRenderParams<T>>(resolvedContent.content) && resolvedContent.totalParams) {
            pooledCell.snippet?.dispose();
            pooledCell.snippet = null;
            pooledCell.groupSnippet?.dispose();
            pooledCell.groupSnippet = null;
            if (pooledCell.totalSnippet) {
                pooledCell.totalSnippet.update(resolvedContent.content, resolvedContent.totalParams);
            } else {
                pooledCell.content.replaceChildren();
                pooledCell.totalSnippet = mountSnippet(pooledCell.content, resolvedContent.content, resolvedContent.totalParams);
            }
        } else if (isSnippet<CellRenderParams<T>>(resolvedContent.content) && resolvedContent.params) {
            pooledCell.totalSnippet?.dispose();
            pooledCell.totalSnippet = null;
            pooledCell.groupSnippet?.dispose();
            pooledCell.groupSnippet = null;
            if (pooledCell.snippet) {
                pooledCell.snippet.update(resolvedContent.content, resolvedContent.params);
            } else {
                pooledCell.content.replaceChildren();
                pooledCell.snippet = mountSnippet(pooledCell.content, resolvedContent.content, resolvedContent.params);
            }
        } else if (isSnippet<GroupRowRenderParams<T>>(resolvedContent.content) && resolvedContent.groupParams) {
            pooledCell.totalSnippet?.dispose();
            pooledCell.totalSnippet = null;
            pooledCell.snippet?.dispose();
            pooledCell.snippet = null;
            if (pooledCell.groupSnippet) {
                pooledCell.groupSnippet.update(resolvedContent.content, resolvedContent.groupParams);
            } else {
                pooledCell.content.replaceChildren();
                pooledCell.groupSnippet = mountSnippet(pooledCell.content, resolvedContent.content, resolvedContent.groupParams);
            }
        } else {
            pooledCell.totalSnippet?.dispose();
            pooledCell.totalSnippet = null;
            pooledCell.snippet?.dispose();
            pooledCell.snippet = null;
            pooledCell.groupSnippet?.dispose();
            pooledCell.groupSnippet = null;
            setContent(pooledCell.content, resolvedContent.content);
        }
    }

    function isScrollActive(): boolean {
        return performance.now() - lastScrollTime < SCROLL_IDLE_WINDOW;
    }

    function flushPendingAnchor(): void {
        anchorFlushTimerId = 0;
        const correction: number = pendingAnchorCorrection;
        if (correction === 0) return;
        if (isScrollActive()) {
            anchorFlushTimerId = window.setTimeout(flushPendingAnchor, SCROLL_IDLE_WINDOW);
            return;
        }

        pendingAnchorCorrection = 0;
        verticalViewport.scrollTop = Math.max(0, verticalViewport.scrollTop + correction);
        scrollSample = {
            top: verticalViewport.scrollTop,
            left: horizontalViewport.scrollLeft,
            time: performance.now(),
            velocity: 0,
        };
        syncPool();
    }

    function scheduleAnchorFlush(): void {
        if (anchorFlushTimerId !== 0) window.clearTimeout(anchorFlushTimerId);
        anchorFlushTimerId = window.setTimeout(flushPendingAnchor, SCROLL_IDLE_WINDOW);
    }

    function flushPendingHeights(): void {
        heightFlushFrameId = 0;
        if (pendingHeightCount === 0) return;
        pendingHeightCount = 0;
        const correction: number = pendingHeightCorrection;
        pendingHeightCorrection = 0;

        if (correction !== 0) {
            if (isScrollActive()) {
                pendingAnchorCorrection += correction;
                scheduleAnchorFlush();
            } else {
                verticalViewport.scrollTop = Math.max(0, verticalViewport.scrollTop + correction);
                scrollSample = {
                    top: verticalViewport.scrollTop,
                    left: horizontalViewport.scrollLeft,
                    time: performance.now(),
                    velocity: 0,
                };
            }
        }
        syncPool();
    }

    function scheduleHeightFlush(): void {
        if (heightFlushFrameId !== 0) return;
        heightFlushFrameId = window.requestAnimationFrame(flushPendingHeights);
    }

    function measureRowHostHeight(host: HTMLDivElement, layer: PoolLayer<T>): void {
        if (!mounted || grid.getState().groupBy.length > 0) return;
        const row: PooledRow<unknown> | undefined = boundRows.get(host);
        if (!row || isGroupRow(row.data)) return;

        const hasWrapText: boolean = layer.columns.some((column) => column.column.wrapText);
        let measured: number;
        if (hasWrapText) {
            const previousHeight: string = host.style.height;
            const previousMinHeight: string = host.style.minHeight;
            const previousOverflow: string = host.style.overflow;
            host.style.height = "auto";
            host.style.minHeight = "";
            host.style.overflow = "visible";
            measured = host.scrollHeight;
            host.style.height = previousHeight;
            host.style.minHeight = previousMinHeight;
            host.style.overflow = previousOverflow;
        } else {
            measured = host.scrollHeight;
        }
        if (measured <= 0 || Math.abs(measured - row.height) < 1) return;

        pendingHeightCorrection += grid.setRowHeight(row.index, measured, { anchor: false, notify: false });
        pendingHeightCount += 1;
        scheduleHeightFlush();
    }

    function scheduleRowHeightMeasurement(host: HTMLDivElement, layer: PoolLayer<T>, row: PooledRow<unknown>): void {
        const version: number = (rowMeasureVersions.get(host) ?? 0) + 1;
        rowMeasureVersions.set(host, version);
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (!mounted || rowMeasureVersions.get(host) !== version) return;
                const currentRow: PooledRow<unknown> | undefined = boundRows.get(host);
                if (!currentRow || currentRow.index !== row.index) return;
                measureRowHostHeight(host, layer);
            });
        });
    }

    function getVisibleNavigationColumns(): ColumnLeafDef<T>[] {
        const viewportData: ViewportData<T> = grid.getViewportData();
        return [...viewportData.pinnedLeftLeafColumns, ...viewportData.leafColumns, ...viewportData.pinnedRightLeafColumns];
    }

    function syncActiveCellPresentation(activeCell: ActiveCell | null): void {
        for (const cell of Array.from(rootElement.querySelectorAll<HTMLElement>('[role="gridcell"][data-column-id]'))) {
            const rowElement: HTMLElement | null = cell.closest<HTMLElement>("[data-row-index]");
            const isActive: boolean =
                activeCell !== null && Number(rowElement?.dataset.rowIndex) === activeCell.rowIndex && cell.dataset.columnId === activeCell.columnId;
            cell.tabIndex = isActive ? 0 : -1;
            if (isActive) cell.setAttribute("data-active", "true");
            else cell.removeAttribute("data-active");
        }
    }

    function focusGridCell(rowIndex: number, columnId: string, attempts: number = 0): void {
        if (!mounted || !rootElement?.isConnected) {
            pendingCellNavigation = null;
            return;
        }
        const cell: HTMLElement | undefined = Array.from(rootElement.querySelectorAll<HTMLElement>('[role="gridcell"][data-column-id]')).find((candidate) => {
            const rowElement: HTMLElement | null = candidate.closest<HTMLElement>("[data-row-index]");
            return rowElement?.dataset.rowIndex === String(rowIndex) && candidate.dataset.columnId === columnId;
        });
        if (cell) {
            cell.focus({ preventScroll: true });
        } else if (attempts < 12) {
            requestAnimationFrame(() => focusGridCell(rowIndex, columnId, attempts + 1));
        } else {
            pendingCellNavigation = null;
        }
    }

    function moveGridCell(row: PooledRow<unknown>, column: ColumnLeafDef<T>, event: KeyboardEvent): void {
        const editingCell: GridState<T>["editingCell"] = grid.getState().editingCell;
        const currentTarget: EventTarget | null = event.currentTarget;
        const isCellTarget: boolean = currentTarget instanceof HTMLElement && event.target === currentTarget;
        if (isCellTarget && editingCell === null && event.key === " ") {
            event.preventDefault();
            if (!isGroupRow(row.data)) grid.rowClick({ ...rowParams(row), ctrlKey: event.ctrlKey || event.metaKey, shiftKey: event.shiftKey });
            return;
        }
        if (isCellTarget && editingCell === null && (event.key === "Enter" || event.key === "F2")) {
            if (!isGroupRow(row.data) && grid.isCellEditable(row.rowId, column.id, row.index)) {
                event.preventDefault();
                grid.startEdit(row.rowId, column.id, row.index);
                requestAnimationFrame(() =>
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
            pageSize: Math.max(1, Math.floor(verticalViewport.clientHeight / Math.max(1, row.height))),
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
        pendingCellNavigation = { rowIndex: target.rowIndex, columnId: targetColumn.id, edit: editingCell !== null };
        grid.setActiveCell({ rowIndex: target.rowIndex, columnId: targetColumn.id });
        syncActiveCellPresentation({ rowIndex: target.rowIndex, columnId: targetColumn.id });

        const viewportData: ViewportData<T> = grid.getViewportData();
        let nextScrollTop: number = grid.getScrollPosition().scrollTop;
        let nextScrollLeft: number = grid.getScrollPosition().scrollLeft;
        const targetTop: number = grid.getRowTop(target.rowIndex);
        const targetHeight: number = grid.getRowHeight(target.rowIndex);
        if (targetTop < nextScrollTop) nextScrollTop = targetTop;
        else if (targetTop + targetHeight > nextScrollTop + verticalViewport.clientHeight) {
            nextScrollTop = targetTop + targetHeight - verticalViewport.clientHeight;
        }
        const centerColumnIndex: number = viewportData.leafColumns.findIndex((item) => item.id === targetColumn.id);
        if (centerColumnIndex >= 0) {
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
        requestAnimationFrame(() => focusGridCell(target.rowIndex, targetColumn.id));
    }

    function createPool(layer: PoolLayer<T>): DomPool<unknown> {
        return new DomPool<unknown>({
            rowHeight: grid.getState().rowHeight,
            getRowId: (row: unknown, index: number): RowId => {
                if (isRecord(row) && (typeof row.id === "string" || typeof row.id === "number")) return row.id;
                return grid.getRowId(getLeafData(row) as T, index);
            },
            bindings: {
                createRow: (): HTMLDivElement => {
                    const host: HTMLDivElement = document.createElement("div");
                    host.className = "omnigrid-row";
                    host.setAttribute("role", "row");
                    host.style.left = "0";
                    host.style.position = "absolute";
                    host.style.top = "0";
                    host.addEventListener("click", (event: MouseEvent) => {
                        const row: PooledRow<unknown> | undefined = boundRows.get(host);
                        if (!row) return;
                        if (isGroupRow(row.data)) {
                            if (row.data.totalKind) return;
                            toggleGroup(row.data.id);
                            return;
                        }
                        const payload: RowClickEvent<T> = {
                            ...rowParams(row),
                            ctrlKey: event.ctrlKey || event.metaKey,
                            shiftKey: event.shiftKey,
                        };
                        grid.rowClick(payload);
                    });
                    host.addEventListener("mouseenter", () => {
                        const row: PooledRow<unknown> | undefined = boundRows.get(host);
                        if (row) setRowHover(row, true);
                    });
                    host.addEventListener("mouseleave", (event: MouseEvent) => {
                        const row: PooledRow<unknown> | undefined = boundRows.get(host);
                        if (row) setRowHover(row, false, event.relatedTarget);
                    });
                    host.addEventListener("mousedown", (event: MouseEvent) => {
                        if (event.shiftKey) event.preventDefault();
                    });
                    const target: HTMLDivElement | null = layer.rowsLayer;
                    if (!target) throw new Error("Cannot create a row pool before its layer is mounted.");
                    target.appendChild(host);
                    const observer: ResizeObserver = new ResizeObserver(() => measureRowHostHeight(host, layer));
                    rowResizeObservers.set(host, observer);
                    observer.observe(host);
                    return host;
                },
                bindRow: (host: object, row: PooledRow<unknown>): void => {
                    const element: HTMLDivElement = host as HTMLDivElement;
                    const viewportData: ViewportData<T> | null = layer.viewportData;
                    if (!viewportData) return;
                    boundRows.set(host, row);
                    element.dataset.rowIndex = String(row.index);
                    if (isGroupRow(row.data) && row.data.totalKind) element.dataset.totalRow = row.data.totalKind;
                    else delete element.dataset.totalRow;
                    updateRowClasses(element, row);
                    element.setAttribute("aria-rowindex", String(viewportData.headerRowCount + row.index + 2));
                    element.setAttribute("aria-selected", String(element.classList.contains("omnigrid-row-selected")));
                    const params: RowRenderParams<T> = rowParams(row);
                    for (const property of appliedRowStyleKeys.get(host) ?? []) element.style.removeProperty(property);
                    const rowStyle: RowStyle | undefined = {
                        ...options.rowStyle,
                        ...options.getRowStyle?.(params),
                    };
                    element.style.height = `${row.height}px`;
                    element.style.width = `${row.width}px`;
                    cancelRowAnimation(element);
                    const currentOffsetY: number = row.offsetY - currentScrollTop;
                    element.style.transform = `translate3d(0, ${currentOffsetY}px, 0)`;
                    const previousOffsetY: number | undefined = layer.animationPositions?.get(row.rowId);
                    if (previousOffsetY !== undefined) animateRowFrom(element, previousOffsetY, currentOffsetY);
                    appliedRowStyleKeys.set(host, applyStyles(element, rowStyle));

                    const columns = layer.columns;
                    const spanLayout: RowSpanLayout | null = getLayerSpanLayout(viewportData, row.data, row.index, layer);
                    let cells: PooledCell<T>[] | undefined = pooledCellsByRow.get(host);
                    if (!cells) {
                        cells = [];
                        pooledCellsByRow.set(host, cells);
                    }
                    for (let index: number = 0; index < columns.length; index += 1) {
                        const layout = columns[index];
                        if (!layout) continue;
                        let pooledCell: PooledCell<T> | undefined = cells[index];
                        if (!pooledCell) {
                            const cell: HTMLDivElement = document.createElement("div");
                            const content: HTMLDivElement = document.createElement("div");
                            content.className = "omnigrid-cell-content";
                            cell.appendChild(content);
                            pooledCell = {
                                element: cell,
                                content,
                                snippet: null,
                                groupSnippet: null,
                                totalSnippet: null,
                                editorNode: null,
                                editorSnippet: null,
                                editorCleanups: new Set(),
                                editorType: null,
                                editorDraftValue: undefined,
                                editorError: undefined,
                                flashKey: null,
                                flashTimestamp: undefined,
                            };
                            let lastTouchTap: TouchTap | null = null;
                            let pendingTouchTap: PendingTouchTap | null = null;
                            const startCellEdit: () => void = (): void => {
                                const currentRow: PooledRow<unknown> | undefined = boundRows.get(host);
                                const columnId: string | undefined = cell.dataset.columnId;
                                const currentColumn: ColumnLeafDef<T> | undefined = flattenColumns(grid.getState().columns).find(
                                    (item) => item.id === columnId,
                                );
                                if (currentRow && currentColumn && !isGroupRow(currentRow.data)) {
                                    grid.startEdit(currentRow.rowId, currentColumn.id, currentRow.index);
                                }
                            };
                            cell.addEventListener("pointerdown", (event: PointerEvent) => {
                                if (event.pointerType !== "touch") {
                                    lastTouchTap = null;
                                    pendingTouchTap = null;
                                    return;
                                }
                                const tap: TouchTap = { timestamp: event.timeStamp, clientX: event.clientX, clientY: event.clientY };
                                const elapsed: number = lastTouchTap ? tap.timestamp - lastTouchTap.timestamp : Number.POSITIVE_INFINITY;
                                const distance: number = lastTouchTap
                                    ? Math.hypot(tap.clientX - lastTouchTap.clientX, tap.clientY - lastTouchTap.clientY)
                                    : Number.POSITIVE_INFINITY;
                                pendingTouchTap = {
                                    ...tap,
                                    isDoubleTap: elapsed >= 0 && elapsed <= touchDoubleTapDelayMs && distance <= touchDoubleTapDistancePx,
                                };
                            });
                            cell.addEventListener("pointermove", (event: PointerEvent) => {
                                if (
                                    pendingTouchTap &&
                                    event.pointerType === "touch" &&
                                    Math.hypot(event.clientX - pendingTouchTap.clientX, event.clientY - pendingTouchTap.clientY) > touchDoubleTapDistancePx
                                ) {
                                    pendingTouchTap = null;
                                    lastTouchTap = null;
                                }
                            });
                            cell.addEventListener("pointercancel", () => {
                                pendingTouchTap = null;
                                lastTouchTap = null;
                            });
                            cell.addEventListener("dblclick", (event: MouseEvent) => {
                                event.stopPropagation();
                                startCellEdit();
                            });
                            cell.addEventListener("click", (event: MouseEvent) => {
                                const currentRow: PooledRow<unknown> | undefined = boundRows.get(host);
                                const columnId: string | undefined = cell.dataset.columnId;
                                const currentColumn: ColumnLeafDef<T> | undefined = flattenColumns(grid.getState().columns).find(
                                    (item) => item.id === columnId,
                                );
                                if (currentRow && currentColumn) {
                                    const activeCell: ActiveCell = { rowIndex: currentRow.index, columnId: currentColumn.id };
                                    grid.setActiveCell(activeCell);
                                    syncActiveCellPresentation(activeCell);
                                }
                                const interactiveTarget: boolean =
                                    event.target instanceof Element &&
                                    event.target !== cell &&
                                    event.target.closest("a, button, input, select, textarea, [contenteditable='true']") !== null;
                                if (!interactiveTarget) cell.focus({ preventScroll: true });
                                const touchTap: PendingTouchTap | null = pendingTouchTap;
                                pendingTouchTap = null;
                                if (touchTap?.isDoubleTap) {
                                    lastTouchTap = null;
                                    startCellEdit();
                                } else {
                                    lastTouchTap = touchTap;
                                }
                            });
                            cell.addEventListener("keydown", (event: KeyboardEvent) => {
                                const currentRow: PooledRow<unknown> | undefined = boundRows.get(host);
                                const columnId: string | undefined = cell.dataset.columnId;
                                const currentColumn: ColumnLeafDef<T> | undefined = flattenColumns(grid.getState().columns).find(
                                    (item) => item.id === columnId,
                                );
                                const activeEdit: GridState<T>["editingCell"] = grid.getState().editingCell;
                                if (
                                    event.key === "Escape" &&
                                    activeEdit !== null &&
                                    activeEdit.rowId === currentRow?.rowId &&
                                    activeEdit.columnId === currentColumn?.id
                                ) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    grid.cancelEdit();
                                    return;
                                }
                                if (
                                    event.key === "Enter" &&
                                    event.target !== cell &&
                                    activeEdit !== null &&
                                    activeEdit.rowId === currentRow?.rowId &&
                                    activeEdit.columnId === currentColumn?.id &&
                                    currentColumn &&
                                    getCellEditorType(currentColumn, activeEdit.initialValue) === "checkbox"
                                ) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    grid.commitEdit();
                                    return;
                                }
                                if (currentRow && currentColumn) moveGridCell(currentRow, currentColumn, event);
                            });
                            cell.addEventListener("focus", () => {
                                const currentRow: PooledRow<unknown> | undefined = boundRows.get(host);
                                const columnId: string | undefined = cell.dataset.columnId;
                                const currentColumn: ColumnLeafDef<T> | undefined = flattenColumns(grid.getState().columns).find(
                                    (item) => item.id === columnId,
                                );
                                if (!currentRow || !currentColumn) return;
                                const activeCell: ActiveCell = { rowIndex: currentRow.index, columnId: currentColumn.id };
                                grid.setActiveCell(activeCell);
                                syncActiveCellPresentation(activeCell);
                                const pending: typeof pendingCellNavigation = pendingCellNavigation;
                                if (
                                    pending?.rowIndex === currentRow.index &&
                                    pending.columnId === currentColumn.id &&
                                    pending.edit &&
                                    !isGroupRow(currentRow.data) &&
                                    grid.isCellEditable(currentRow.rowId, currentColumn.id, currentRow.index)
                                ) {
                                    grid.startEdit(currentRow.rowId, currentColumn.id, currentRow.index);
                                    requestAnimationFrame(() => {
                                        cell.querySelector<HTMLElement>(".omnigrid-cell-editor-control")?.focus({ preventScroll: true });
                                    });
                                    pendingCellNavigation = null;
                                }
                            });
                            cell.addEventListener("focusout", (event: FocusEvent) => {
                                const activeEdit: GridState<T>["editingCell"] = grid.getState().editingCell;
                                const currentRow: PooledRow<unknown> | undefined = boundRows.get(host);
                                const columnId: string | undefined = cell.dataset.columnId;
                                if (!activeEdit || activeEdit.rowId !== currentRow?.rowId || activeEdit.columnId !== columnId) {
                                    return;
                                }
                                const target: EventTarget | null = event.relatedTarget;
                                if (
                                    target instanceof Node &&
                                    (cell.contains(target) ||
                                        (target instanceof Element && target.closest("[data-omnigrid-nested-popup], [data-omnigrid-filter-trigger]") !== null))
                                ) {
                                    return;
                                }
                                if (!grid.commitEdit()) {
                                    window.requestAnimationFrame(() => {
                                        cell.querySelector<HTMLElement>(".omnigrid-cell-editor-control")?.focus({
                                            preventScroll: true,
                                        });
                                    });
                                }
                            });
                            cells[index] = pooledCell;
                        }
                        const cell: HTMLDivElement = pooledCell.element;
                        const hadFlashClass: boolean = cell.classList.contains("omnigrid-cell-flashed");
                        const flashKey: string = `${row.rowId}:${layout.column.id}`;
                        const flashTimestamp: number | undefined = layout.column.cellFlash === false ? undefined : grid.getState().flashedCells.get(flashKey);
                        const isFlashed: boolean =
                            cellFlashDurationMs !== false && flashTimestamp !== undefined && Date.now() - flashTimestamp <= cellFlashDurationMs;
                        const preserveFlash: boolean =
                            hadFlashClass && isFlashed && pooledCell.flashKey === flashKey && pooledCell.flashTimestamp === flashTimestamp;
                        const restartFlash: boolean = hadFlashClass && isFlashed && !preserveFlash;
                        for (const property of appliedCellStyleKeys.get(cell) ?? []) {
                            cell.style.removeProperty(property);
                        }
                        cell.setAttribute("role", "gridcell");
                        cell.dataset.columnId = layout.column.id;
                        const editable: boolean = !isGroupRow(row.data) && grid.isCellEditable(row.rowId, layout.column.id, row.index);
                        const activeCell: ActiveCell | null = grid.getState().activeCell;
                        const visibleColumns: ColumnLeafDef<T>[] = getVisibleNavigationColumns();
                        const active: boolean = activeCell?.rowIndex === row.index && activeCell.columnId === layout.column.id;
                        cell.tabIndex = active ? 0 : -1;
                        if (active) cell.setAttribute("data-active", "true");
                        else cell.removeAttribute("data-active");
                        cell.setAttribute("aria-colindex", String(visibleColumns.findIndex((column) => column.id === layout.column.id) + 1));
                        cell.setAttribute("aria-rowindex", String(viewportData.headerRowCount + row.index + 2));
                        cell.setAttribute("aria-readonly", String(!editable));
                        cell.className = preserveFlash ? "omnigrid-cell-flashed" : "";
                        cell.style.position = "absolute";
                        cell.style.top = "0";
                        const covered: boolean = spanLayout?.spans[index]?.covered ?? false;
                        if (covered) {
                            pooledCell.snippet?.dispose();
                            pooledCell.snippet = null;
                            pooledCell.groupSnippet?.dispose();
                            pooledCell.groupSnippet = null;
                            pooledCell.content.replaceChildren();
                            pooledCell.flashKey = null;
                            pooledCell.flashTimestamp = undefined;
                            cell.style.left = `${OFFSCREEN_X}px`;
                            cell.style.width = "0px";
                            cell.style.padding = "";
                            continue;
                        }
                        cell.style.left = `${(spanLayout?.offsets[index] ?? layout.offset) - layer.originX}px`;
                        cell.style.width = `${spanLayout?.widths[index] ?? layout.width}px`;
                        cell.style.justifyContent =
                            layout.column.align === "center"
                                ? "center"
                                : layout.column.align === "right"
                                  ? "flex-end"
                                  : layout.column.align === "left"
                                    ? "flex-start"
                                    : "";

                        renderPooledCellContent(pooledCell, row, layout.column);
                        const cellData: T = getLeafData(row.data) as T;
                        const cellParams: CellRenderParams<T> = {
                            id: row.rowId,
                            index: row.index,
                            data: cellData,
                            column: layout.column,
                            isFlashed,
                            flashTimestamp,
                        };
                        const presentation: ResolvedColumnPresentation = getColumnPresentation(layout.column);
                        const baseCellClass: string = resolveCellClasses(layout.column, cellParams, presentation.classes);
                        const cellClass: string = isFlashed
                            ? baseCellClass
                                ? `${baseCellClass} omnigrid-cell-flashed`
                                : "omnigrid-cell-flashed"
                            : baseCellClass;
                        if (restartFlash) cell.offsetHeight;
                        if (cellClass) cell.classList.add(...cellClass.split(/\s+/).filter(Boolean));
                        pooledCell.flashKey = isFlashed ? flashKey : null;
                        pooledCell.flashTimestamp = isFlashed ? flashTimestamp : undefined;
                        cell.style.padding = "";
                        appliedCellStyleKeys.set(cell, applyStyles(cell, resolveCellStyle(layout.column, cellParams, presentation.style)));
                        applyCellWrapStyles(cell, pooledCell.content, layout.column);
                        const currentCell: Element | undefined = element.children[index];
                        if (currentCell !== cell) element.insertBefore(cell, currentCell ?? null);
                    }
                    while (element.children.length > columns.length) {
                        element.lastElementChild?.remove();
                    }
                    scheduleRowHeightMeasurement(element, layer, row);
                },
                transformRow: (host: object, offsetY: number): void => {
                    (host as HTMLDivElement).style.transform = `translate3d(0, ${offsetY - currentScrollTop}px, 0)`;
                },
                recycleRow: (host: object): void => {
                    cancelRowAnimation(host as HTMLDivElement);
                    boundRows.delete(host);
                    rowMeasureVersions.set(host, (rowMeasureVersions.get(host) ?? 0) + 1);
                    const element: HTMLDivElement = host as HTMLDivElement;
                    element.replaceChildren();
                    for (const cell of pooledCellsByRow.get(host) ?? []) {
                        if (!cell.snippet && !cell.groupSnippet && !cell.totalSnippet) cell.content.replaceChildren();
                    }
                    delete element.dataset.rowIndex;
                },
                resizeRow: (host: object, rowHeight: number): void => {
                    (host as HTMLDivElement).style.height = `${rowHeight}px`;
                },
                updateRowIndex: (host: object, rowIndex: number): void => {
                    const element: HTMLDivElement = host as HTMLDivElement;
                    element.dataset.rowIndex = String(rowIndex);
                    const ariaRowIndex: string = String(grid.getViewportData().headerRowCount + rowIndex + 2);
                    element.setAttribute("aria-rowindex", ariaRowIndex);
                    for (const cell of Array.from(element.querySelectorAll<HTMLElement>('[role="gridcell"]'))) {
                        cell.setAttribute("aria-rowindex", ariaRowIndex);
                    }
                },
            },
        });
    }

    function renderHeaderPane(
        pane: HTMLDivElement,
        columns: ViewportData<T>["columns"],
        originX: number,
        width: number,
        viewportData: ViewportData<T>,
        rowHeight: number,
    ): void {
        pane.replaceChildren();
        if (columns.length === 0) return;
        const totalHeaderHeight: number = rowHeight * (viewportData.headerRowCount + 1);
        pane.style.height = `${totalHeaderHeight}px`;
        pane.style.width = `${width}px`;
        const extensionContext: SlotRenderContext<T> = { api: grid, state: grid.getState() };

        const renderHeaderExtensions = (column: ColumnLeafDef<T>, index: number, position: ColumnHeaderExtensionPosition): HTMLElement[] => {
            const params: HeaderRenderParams<T> = { column, index };
            const wrappers: HTMLElement[] = [];
            for (const extension of headerExtensionsSnapshot) {
                if ((extension.position ?? "end") !== position) continue;
                const content: unknown = extension.render(params);
                if (!hasSlotContent(content)) continue;
                const wrapper: HTMLElement = document.createElement(position === "overlay" ? "div" : "span");
                wrapper.className = position === "overlay" ? "omnigrid-header-overlay-item" : "omnigrid-header-extension";
                if (isSnippet<HeaderRenderParams<T>>(content)) {
                    const mountedSnippet: MountedSnippet<HeaderRenderParams<T>> = mountSnippet(wrapper, content, params);
                    headerExtensionSnippetDisposers.add(() => mountedSnippet.dispose());
                } else {
                    const node: Node | null = materializeSlotContent(
                        content,
                        extensionContext,
                        grid,
                        options.slotComponents ?? {},
                        options.controlRenderers,
                        mountHeaderExtensionSnippet,
                        undefined,
                        registerHeaderExtensionControlCleanup,
                    );
                    if (!node) continue;
                    wrapper.appendChild(node);
                }
                wrappers.push(wrapper);
            }
            return wrappers;
        };

        for (let depth: number = 0; depth < viewportData.headerRowCount; depth += 1) {
            const groupRow: HTMLDivElement = document.createElement("div");
            groupRow.className = "omnigrid-header-row omnigrid-header-group-row";
            groupRow.setAttribute("role", "row");
            groupRow.setAttribute("aria-rowindex", String(depth + 1));
            groupRow.style.height = `${rowHeight}px`;
            groupRow.style.left = "0";
            groupRow.style.overflow = "hidden";
            groupRow.style.position = "absolute";
            groupRow.style.top = `${depth * rowHeight}px`;
            groupRow.style.width = `${width}px`;

            const segments = computeGroupSegments(viewportData.columnGroups, columns, depth, originX);
            for (const segment of segments) {
                const group: ColumnGroupDef<T> = segment.group;
                const groupParams: HeaderGroupRenderParams<T> = {
                    group,
                    column: group,
                    depth,
                    columnCount: segment.columnCount,
                };
                const groupClass: string | undefined = typeof group.headerClass === "function" ? group.headerClass(groupParams) : group.headerClass;
                const cellClass: string | undefined = [
                    "omnigrid-header-cell",
                    "omnigrid-header-group-cell",
                    groupClass,
                    group.getHeaderClass?.(groupParams),
                    ...Object.entries(group.headerClassRules ?? {})
                        .filter(([, predicate]) => predicate(groupParams))
                        .map(([className]) => className),
                ]
                    .filter(Boolean)
                    .join(" ");
                const cell: HTMLDivElement = document.createElement("div");
                cell.setAttribute("role", "columnheader");
                cell.setAttribute("aria-colspan", String(segment.columnCount));
                cell.className = cellClass;
                cell.draggable = group.movable === true;
                if (group.movable === true) cell.dataset.movable = "true";

                const align = group.headerAlign;
                cell.style.alignItems = "center";
                cell.style.display = "flex";
                cell.style.fontWeight = "600";
                cell.style.justifyContent = align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";
                cell.style.overflow = "hidden";
                cell.style.padding = "0 calc(12px * var(--omnigrid-scale, 1))";
                cell.style.whiteSpace = "nowrap";
                const groupStyle: HeaderStyle | undefined = {
                    ...group.headerStyle,
                    ...group.getHeaderStyle?.(groupParams),
                };
                applyStyles(cell, groupStyle);
                cell.style.left = `${Math.round(segment.left)}px`;
                cell.style.position = "absolute";
                cell.style.top = "0";
                cell.style.width = `${segment.width}px`;
                cell.style.height = `${rowHeight}px`;

                const label: unknown = group.headerRenderer ? group.headerRenderer(group) : (group.header ?? "");
                if (isSnippet<ColumnDef<T>>(label)) {
                    headerSnippetMounts.push(mountSnippet(cell, label, group));
                } else {
                    setContent(cell, label);
                }
                cell.addEventListener("dragstart", (event: DragEvent) => {
                    if (group.movable !== true || !event.dataTransfer) {
                        event.preventDefault();
                        return;
                    }
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData(COLUMN_DRAG_TYPE, group.id);
                    grid.emit("columnDragStart", { columnId: group.id });
                });
                cell.addEventListener("dragover", (event: DragEvent) => {
                    if (!event.dataTransfer || !Array.from(event.dataTransfer.types).includes(COLUMN_DRAG_TYPE)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                });
                cell.addEventListener("dragend", () => grid.emit("columnDragEnd", { columnId: group.id }));
                cell.addEventListener("drop", (event: DragEvent) => {
                    const sourceColumnId: string = event.dataTransfer?.getData(COLUMN_DRAG_TYPE) ?? "";
                    if (!sourceColumnId) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const bounds: DOMRect = cell.getBoundingClientRect();
                    grid.emit("columnDrop", {
                        sourceColumnId,
                        targetColumnId: group.id,
                        position: event.clientX < bounds.left + bounds.width / 2 ? "before" : "after",
                    });
                });
                groupRow.appendChild(cell);
            }
            pane.appendChild(groupRow);
        }

        const leafRow: HTMLDivElement = document.createElement("div");
        leafRow.className = "omnigrid-header-row omnigrid-leaf-header-row";
        leafRow.setAttribute("role", "row");
        leafRow.setAttribute("aria-rowindex", String(viewportData.headerRowCount + 1));
        leafRow.style.height = `${rowHeight}px`;
        leafRow.style.left = "0";
        leafRow.style.overflow = "visible";
        leafRow.style.position = "absolute";
        leafRow.style.top = `${viewportData.headerRowCount * rowHeight}px`;
        leafRow.style.width = `${width}px`;

        for (const layout of columns) {
            const column: ColumnLeafDef<T> = layout.column;
            const state: GridState<T> = grid.getState();
            const deepestDepth: number = viewportData.columnGroupDepth.get(layout.index) ?? -1;
            const gapRows: number = viewportData.headerRowCount - 1 - deepestDepth;
            const headerParams: HeaderRenderParams<T> = { column, index: layout.index };
            const staticHeaderClass: string | undefined = typeof column.headerClass === "function" ? column.headerClass(headerParams) : column.headerClass;
            const ruleClasses: string[] = Object.entries(column.headerClassRules ?? {})
                .filter(([, predicate]) => predicate(headerParams))
                .map(([className]) => className);
            const headerClasses: Array<string | undefined> = [
                "omnigrid-header-cell",
                gapRows > 0 ? "omnigrid-header-cell-full-height" : undefined,
                staticHeaderClass,
                ...ruleClasses,
                column.getHeaderClass?.(headerParams),
            ];
            const cell: HTMLDivElement = document.createElement("div");
            cell.setAttribute("role", "columnheader");
            cell.setAttribute("aria-colindex", String(getVisibleNavigationColumns().findIndex((item) => item.id === column.id) + 1));
            cell.dataset.columnId = column.id;
            cell.className = headerClasses.filter(Boolean).join(" ");
            cell.style.left = `${layout.offset - originX}px`;
            cell.style.position = "absolute";
            cell.style.top = `${-gapRows * rowHeight}px`;
            cell.style.height = `${(gapRows + 1) * rowHeight}px`;
            cell.style.width = `${layout.width}px`;
            cell.style.fontWeight = "600";
            applyStyles(cell, {
                ...column.headerStyle,
                ...column.getHeaderStyle?.(headerParams),
            });
            cell.style.touchAction = "none";
            cell.tabIndex = 0;
            cell.draggable = column.movable === true;
            if (column.sortState) cell.dataset.sort = column.sortState;
            if (column.sortIndex !== undefined) cell.dataset.sortIndex = String(column.sortIndex);
            if (column.sortable === true) cell.dataset.sortable = "true";
            if (column.movable === true) cell.dataset.movable = "true";
            cell.setAttribute("aria-sort", column.sortState === "asc" ? "ascending" : column.sortState === "desc" ? "descending" : "none");

            const startExtensions: HTMLElement[] = renderHeaderExtensions(column, layout.index, "start");
            const endExtensions: HTMLElement[] = renderHeaderExtensions(column, layout.index, "end");
            const overlayExtensions: HTMLElement[] = renderHeaderExtensions(column, layout.index, "overlay");
            if (rootElement.dataset.omnigridResizingColumn === column.id) {
                for (const extension of overlayExtensions) {
                    extension.querySelector(".omnigrid-column-resize-handle")?.classList.add("omnigrid-column-resize-handle-active");
                }
            }
            const groupColumnRole = getGroupColumnRole(column, state.groupBy, state.groupColumnMode);
            const defaultHeader: unknown =
                groupColumnRole.isGroupColumn && state.groupColumnMode === "single" ? state.groupColumnHeader : (column.header ?? "");
            const label: unknown = column.headerRenderer ? column.headerRenderer(column) : defaultHeader;
            const headerMain: HTMLDivElement = document.createElement("div");
            headerMain.className = "omnigrid-header-main";
            headerMain.style.alignItems = "center";
            headerMain.style.display = "flex";
            headerMain.style.flex = "1 1 auto";
            headerMain.style.justifyContent =
                (column.headerAlign ?? column.align) === "center"
                    ? "center"
                    : (column.headerAlign ?? column.align) === "right"
                      ? "flex-end"
                      : (column.headerAlign ?? column.align) === "left"
                        ? "flex-start"
                        : "";
            headerMain.style.minWidth = "0";
            headerMain.style.overflow = "hidden";
            headerMain.style.whiteSpace = "nowrap";
            if (isSnippet<ColumnDef<T>>(label)) {
                headerSnippetMounts.push(mountSnippet(headerMain, label, column));
            } else if (column.headerRenderer) {
                setContent(headerMain, label);
            } else {
                const labelElement: HTMLSpanElement = document.createElement("span");
                labelElement.className = "omnigrid-header-label";
                labelElement.style.flex = "1 1 auto";
                labelElement.style.minWidth = "0";
                labelElement.style.textAlign = column.headerAlign ?? column.align ?? "left";
                labelElement.style.whiteSpace = "nowrap";
                setContent(labelElement, label);
                headerMain.appendChild(labelElement);
            }
            if (startExtensions.length > 0) {
                const start: HTMLSpanElement = document.createElement("span");
                start.className = "omnigrid-header-start";
                start.append(...startExtensions);
                cell.appendChild(start);
            }
            cell.appendChild(headerMain);

            const tools: HTMLSpanElement = document.createElement("span");
            tools.className = "omnigrid-header-tools";
            if (column.sortState) {
                const indicator: HTMLSpanElement = document.createElement("span");
                indicator.className = "omnigrid-sort-indicator";
                indicator.setAttribute("aria-hidden", "true");
                indicator.textContent = column.sortState === "asc" ? " ▲" : " ▼";
                if (column.sortIndex !== undefined) {
                    const priority: HTMLSpanElement = document.createElement("span");
                    priority.className = "omnigrid-sort-priority";
                    priority.textContent = String(column.sortIndex);
                    indicator.appendChild(priority);
                }
                tools.appendChild(indicator);
            }
            if (column.sortable !== false) {
                cell.addEventListener("click", (event: MouseEvent) => {
                    if ((column as ColumnLeafDef<T> & { stopHeaderClick?: boolean }).stopHeaderClick) {
                        event.stopPropagation();
                        return;
                    }
                    grid.headerClick(column.id, event.shiftKey || event.ctrlKey || event.metaKey);
                });
            }
            cell.addEventListener("keydown", (event: KeyboardEvent) => {
                if (event.key === "Enter" || event.key === " ") grid.headerClick(column.id);
            });
            cell.addEventListener("dragstart", (event: DragEvent) => {
                if (column.movable !== true || !event.dataTransfer) {
                    event.preventDefault();
                    return;
                }
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(COLUMN_DRAG_TYPE, column.id);
                grid.emit("columnDragStart", { columnId: column.id });
            });
            cell.addEventListener("dragover", (event: DragEvent) => {
                if (!event.dataTransfer || !Array.from(event.dataTransfer.types).includes(COLUMN_DRAG_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
            });
            cell.addEventListener("dragend", () => grid.emit("columnDragEnd", { columnId: column.id }));
            cell.addEventListener("drop", (event: DragEvent) => {
                const sourceColumnId: string = event.dataTransfer?.getData(COLUMN_DRAG_TYPE) ?? "";
                if (!sourceColumnId) return;
                event.preventDefault();
                event.stopPropagation();
                const bounds: DOMRect = cell.getBoundingClientRect();
                grid.emit("columnDrop", {
                    sourceColumnId,
                    targetColumnId: column.id,
                    position: event.clientX < bounds.left + bounds.width / 2 ? "before" : "after",
                });
            });
            const filterable: boolean | undefined = (column as ColumnLeafDef<T> & { filterable?: boolean }).filterable;
            if (grid.hasFilterMenu() && filterable !== false) {
                const trigger: HTMLButtonElement = document.createElement("button");
                trigger.type = "button";
                trigger.className = "omnigrid-filter-trigger";
                trigger.dataset.omnigridFilterTrigger = "";
                if (isColumnFiltered(column)) trigger.dataset.active = "true";
                trigger.setAttribute("aria-label", `Filter ${String(column.header ?? column.id)}`);
                trigger.setAttribute("aria-haspopup", "dialog");
                trigger.tabIndex = -1;
                trigger.addEventListener("click", (event: MouseEvent) => {
                    event.stopPropagation();
                    const rect: DOMRect = trigger.getBoundingClientRect();
                    grid.requestFilterMenu(column.id, {
                        x: rect.left,
                        y: rect.top,
                        width: rect.width,
                        height: rect.height,
                    });
                });
                trigger.addEventListener("keydown", (event: KeyboardEvent) => event.stopPropagation());

                const icon: SVGSVGElement = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                icon.setAttribute("viewBox", "0 0 24 24");
                icon.setAttribute("width", "12");
                icon.setAttribute("height", "12");
                icon.setAttribute("fill", "currentColor");
                icon.setAttribute("aria-hidden", "true");
                const path: SVGPathElement = document.createElementNS("http://www.w3.org/2000/svg", "path");
                path.setAttribute("d", "M3 4h18l-7 8.5V20l-4-2v-5.5z");
                icon.appendChild(path);
                trigger.appendChild(icon);
                tools.appendChild(trigger);
            }
            tools.append(...endExtensions);
            if (tools.childElementCount > 0) cell.appendChild(tools);
            if (overlayExtensions.length > 0) {
                const overlay: HTMLDivElement = document.createElement("div");
                overlay.className = "omnigrid-header-overlay";
                overlay.append(...overlayExtensions);
                cell.appendChild(overlay);
            }
            leafRow.appendChild(cell);
        }
        pane.appendChild(leafRow);
    }

    function syncHeader(
        viewportData: ViewportData<T>,
        layout: {
            leftWidth: number;
            centerWidth: number;
            rightWidth: number;
            scrollableWidth: number;
            contentWidth: number;
            scrollbarWidth: number;
        },
    ): void {
        filterModelSnapshot = grid.getFilterModel();
        const currentColumnDefinitions: GridState<T>["columns"] = grid.getState().columns;
        const columnDefinitionsChanged: boolean = currentColumnDefinitions !== previousHeaderColumnDefinitions;
        const currentHeaderExtensions: ColumnHeaderExtension<T>[] = grid.getHeaderExtensions();
        const headerExtensionsChanged: boolean =
            currentHeaderExtensions.length !== headerExtensionsSnapshot.length ||
            currentHeaderExtensions.some((extension, index) => extension !== headerExtensionsSnapshot[index]);
        const columns = [...viewportData.pinnedLeftColumns, ...viewportData.columns, ...viewportData.pinnedRightColumns];
        const key: string = JSON.stringify({
            contentWidth: layout.contentWidth,
            scrollbarWidth: layout.scrollbarWidth,
            leftWidth: layout.leftWidth,
            centerWidth: layout.centerWidth,
            rightWidth: layout.rightWidth,
            headerRowCount: viewportData.headerRowCount,
            groupBy: grid.getState().groupBy,
            groupColumnMode: grid.getState().groupColumnMode,
            groupColumnHeader: grid.getState().groupColumnHeader,
            hasFilterMenu: grid.hasFilterMenu(),
            filteredColumns: columns.map((item) => [item.column.id, isColumnFiltered(item.column)]),
            columns: columns.map((item) => [item.column.id, item.offset, item.width, item.column.header, item.column.sortState]),
            groups: viewportData.columnGroups.map((view) => [view.group.id, view.group.header, view.startIndex, view.endIndex, view.depth]),
        });
        const selectionState: unknown = (grid.getState() as GridState<T> & { selection?: unknown }).selection;
        const selectionStateChanged: boolean = selectionState !== previousSelectionState;
        const currentHeaderRenderers: Array<ColumnLeafDef<T>["headerRenderer"]> = columns.map((item) => item.column.headerRenderer);
        const currentGroupHeaderRenderers: Array<ColumnGroupDef<T>["headerRenderer"]> = viewportData.columnGroups.map((view) => view.group.headerRenderer);
        const renderersChanged: boolean =
            currentHeaderRenderers.some((renderer, index) => renderer !== previousHeaderRenderers[index]) ||
            currentGroupHeaderRenderers.some((renderer, index) => renderer !== previousGroupHeaderRenderers[index]);
        const groupDefinitionsChanged: boolean =
            viewportData.columnGroups.length !== previousGroupViews.length ||
            viewportData.columnGroups.some((view, index) => {
                const previousView = previousGroupViews[index];
                return (
                    !previousView ||
                    view.group !== previousView.group ||
                    view.startIndex !== previousView.startIndex ||
                    view.endIndex !== previousView.endIndex ||
                    view.depth !== previousView.depth
                );
            });
        if (
            key === headerColumnsKey &&
            !columnDefinitionsChanged &&
            !renderersChanged &&
            !groupDefinitionsChanged &&
            !headerExtensionsChanged &&
            !selectionStateChanged
        )
            return;

        headerColumnsKey = key;
        previousSelectionState = selectionState;
        previousHeaderColumnDefinitions = currentColumnDefinitions;
        headerExtensionsSnapshot = currentHeaderExtensions;
        previousHeaderRenderers = currentHeaderRenderers;
        previousGroupHeaderRenderers = currentGroupHeaderRenderers;
        previousGroupViews = viewportData.columnGroups;
        for (const snippet of headerSnippetMounts) snippet.dispose();
        headerSnippetMounts = [];
        for (const dispose of headerExtensionSnippetDisposers) dispose();
        headerExtensionSnippetDisposers.clear();
        for (const dispose of headerExtensionControlDisposers) dispose();
        headerExtensionControlDisposers.clear();

        const rowHeight: number = grid.getState().headerRowHeight;
        const totalHeaderHeight: number = rowHeight * (viewportData.headerRowCount + 1);
        const headerContentWidth: number = layout.contentWidth + layout.scrollbarWidth;
        headerRow.style.display = "flex";
        headerRow.style.height = `${totalHeaderHeight}px`;
        headerRow.style.width = `${headerContentWidth}px`;
        headerViewport.style.width = `${headerContentWidth}px`;

        leftHeaderPane.className = "omnigrid-pinned omnigrid-pinned-left";
        leftHeaderPane.style.flex = `0 0 ${layout.leftWidth}px`;
        leftHeaderPane.style.left = "0";
        leftHeaderPane.style.position = "sticky";
        leftHeaderPane.style.top = "0";
        leftHeaderPane.style.zIndex = "4";
        centralHeaderPane.className = "omnigrid-scrollable";
        centralHeaderPane.style.flex = `0 0 ${layout.centerWidth}px`;
        centralHeaderPane.style.position = "relative";
        centralHeaderPane.style.zIndex = "1";
        rightHeaderPane.className = "omnigrid-pinned omnigrid-pinned-right";
        rightHeaderPane.style.flex = `0 0 ${layout.rightWidth}px`;
        rightHeaderPane.style.position = "sticky";
        rightHeaderPane.style.right = `${layout.scrollbarWidth}px`;
        rightHeaderPane.style.top = "0";
        rightHeaderPane.style.zIndex = "4";
        headerScrollbarCap.className = "omnigrid-header-scrollbar-cap";
        headerScrollbarCap.style.background = "var(--omnigrid-header-background)";
        headerScrollbarCap.style.borderBottom = "1px solid var(--omnigrid-header-border)";
        headerScrollbarCap.style.flex = `0 0 ${layout.scrollbarWidth}px`;
        headerScrollbarCap.style.position = "sticky";
        headerScrollbarCap.style.right = "0";
        headerScrollbarCap.style.zIndex = "4";

        renderHeaderPane(leftHeaderPane, viewportData.pinnedLeftColumns, 0, layout.leftWidth, viewportData, rowHeight);
        renderHeaderPane(centralHeaderPane, viewportData.columns, layout.leftWidth, layout.centerWidth, viewportData, rowHeight);
        renderHeaderPane(
            rightHeaderPane,
            viewportData.pinnedRightColumns,
            layout.leftWidth + layout.scrollableWidth,
            layout.rightWidth,
            viewportData,
            rowHeight,
        );
    }

    function destroyPoolLayer(layer: PoolLayer<T>): void {
        if (layer.pool) {
            for (const entry of layer.pinnedRows.values()) {
                const host: HTMLDivElement = entry.host;
                cancelRowAnimation(host);
                rowResizeObservers.get(host)?.disconnect();
                rowResizeObservers.delete(host);
                rowMeasureVersions.set(host, (rowMeasureVersions.get(host) ?? 0) + 1);
                boundRows.delete(host);
                for (const cell of pooledCellsByRow.get(host) ?? []) {
                    disposeCellEditor(cell);
                    cell.snippet?.dispose();
                    cell.snippet = null;
                    cell.groupSnippet?.dispose();
                    cell.groupSnippet = null;
                    cell.totalSnippet?.dispose();
                    cell.totalSnippet = null;
                    cell.content.replaceChildren();
                }
                layer.pool.recycleAuxiliaryRow(host);
            }
        }
        layer.pinnedRows.clear();
        if (layer.pool) {
            for (const host of layer.pool.getHosts()) {
                cancelRowAnimation(host as HTMLDivElement);
                rowResizeObservers.get(host)?.disconnect();
                rowResizeObservers.delete(host);
                rowMeasureVersions.set(host, (rowMeasureVersions.get(host) ?? 0) + 1);
                boundRows.delete(host);
                for (const cell of pooledCellsByRow.get(host) ?? []) {
                    disposeCellEditor(cell);
                    cell.snippet?.dispose();
                    cell.snippet = null;
                    cell.groupSnippet?.dispose();
                    cell.groupSnippet = null;
                    cell.totalSnippet?.dispose();
                    cell.totalSnippet = null;
                    cell.content.replaceChildren();
                }
            }
            layer.pool.destroy();
            layer.pool = null;
        }
        layer.rowsLayer?.replaceChildren();
        layer.viewportData = null;
        layer.revision = -1;
        layer.data = null;
        layer.columnsKey = "";
    }

    function syncPoolLayer(
        layer: PoolLayer<T>,
        data: unknown[],
        state: GridState<T>,
        viewportData: ViewportData<T>,
        scrollTop: number,
        synchronous: boolean,
    ): void {
        if (!layer.rowsLayer) return;
        layer.viewportData = viewportData;
        if (layer.columns.length === 0) {
            destroyPoolLayer(layer);
            return;
        }

        const columnsKey: string = JSON.stringify([layer.width, layer.originX, layer.columns.map((item) => [item.column.id, item.offset, item.width])]);
        const pinnedRowWidth: number = layer.columns.reduce<number>(
            (width, column) => Math.max(width, column.offset + column.width - layer.originX),
            layer.width,
        );
        if (!layer.pool) layer.pool = createPool(layer);
        const processedChanged: boolean = layer.data !== null && layer.data !== data;
        const animationPositions: Map<RowId, number> | null =
            options.animateRows && !synchronous && processedChanged
                ? new Map(
                      layer.pool.getHosts().flatMap((host): Array<[RowId, number]> => {
                          const row: PooledRow<unknown> | undefined = boundRows.get(host);
                          return row ? [[row.rowId, row.offsetY - layer.scrollTop]] : [];
                      }),
                  )
                : null;
        layer.animationPositions = animationPositions;
        if (layer.revision !== grid.getRevision() || layer.data !== data) {
            layer.pool.invalidate();
            layer.revision = grid.getRevision();
            layer.data = data;
        }
        if (columnsKey !== layer.columnsKey && layer.columnsKey !== "") layer.pool.invalidate();
        layer.columnsKey = columnsKey;
        layer.scrollTop = scrollTop;

        layer.pool.update({
            data,
            rowRange: viewportData.rowRange,
            rowHeight: state.rowHeight,
            rowOffsets: viewportData.rowOffsets,
            rowHeights: viewportData.rowHeights,
            visibleRowRange: viewportData.visibleRowRange,
            rowWidth: layer.width,
        });
        const activePinnedRows: Set<string> = new Set<string>();
        for (const pinned of viewportData.pinnedBottomRows) {
            const rowId: string = pinned.row.id;
            activePinnedRows.add(rowId);
            let entry = layer.pinnedRows.get(rowId);
            if (!entry) {
                const host: HTMLDivElement = layer.pool.createAuxiliaryRow() as HTMLDivElement;
                host.style.zIndex = "6";
                entry = { host, row: null, columnsKey: "" };
                layer.pinnedRows.set(rowId, entry);
            }
            entry.host.style.display = "";
            if (entry.row !== pinned.row || entry.columnsKey !== columnsKey) {
                const pooledRow: PooledRow<unknown> = {
                    index: pinned.rowIndex ?? -1,
                    rowId: pinned.row.id,
                    data: pinned.row,
                    type: "group",
                    group: pinned.row,
                    offsetY: pinned.offset + scrollTop,
                    height: state.rowHeight,
                    width: pinnedRowWidth,
                };
                layer.pool.bindAuxiliaryRow(entry.host, pooledRow);
                entry.row = pinned.row;
                entry.columnsKey = columnsKey;
            }
            layer.pool.transformAuxiliaryRow(entry.host, pinned.offset + scrollTop);
        }
        for (const [rowKind, entry] of layer.pinnedRows) {
            if (!activePinnedRows.has(rowKind)) entry.host.style.display = "none";
        }
        if (synchronous) {
            for (const rowHost of layer.pool.getHosts()) {
                const rowIndex: number = Number((rowHost as HTMLElement).dataset.rowIndex);
                const rowOffset: number | undefined =
                    viewportData.rowOffsets?.[rowIndex - viewportData.rowRange.start] ?? viewportData.rows[rowIndex - viewportData.rowRange.start]?.offset;
                if (rowOffset !== undefined) {
                    (rowHost as HTMLElement).style.transform = `translate3d(0, ${rowOffset - scrollTop}px, 0)`;
                }
            }
        }
        layer.animationPositions = null;
        layer.scrollTop = scrollTop;
    }

    function refreshVisibleCells(columnIds?: ReadonlySet<string>): void {
        for (const layer of [layers.left, layers.center, layers.right]) {
            if (!layer.pool) continue;
            for (const host of layer.pool.getHosts()) {
                const row: PooledRow<unknown> | undefined = boundRows.get(host);
                if (!row) continue;
                updateRowClasses(host as HTMLElement, row);
                (host as HTMLElement).setAttribute("aria-selected", String((host as HTMLElement).classList.contains("omnigrid-row-selected")));
                const viewportData: ViewportData<T> | null = layer.viewportData;
                const spanLayout: RowSpanLayout | null = viewportData ? getLayerSpanLayout(viewportData, row.data, row.index, layer) : null;
                const cells: PooledCell<T>[] | undefined = pooledCellsByRow.get(host);
                if (!cells) continue;
                for (let index: number = 0; index < layer.columns.length; index += 1) {
                    const layout = layer.columns[index];
                    const pooledCell: PooledCell<T> | undefined = cells[index];
                    if (!layout || !pooledCell || (columnIds && !columnIds.has(layout.column.id))) continue;
                    if (spanLayout?.spans[index]?.covered) continue;
                    const editable: boolean = !isGroupRow(row.data) && grid.isCellEditable(row.rowId, layout.column.id, row.index);
                    const activeCell: ActiveCell | null = grid.getState().activeCell;
                    const columns: ColumnLeafDef<T>[] = getVisibleNavigationColumns();
                    const isActive: boolean = activeCell?.rowIndex === row.index && activeCell.columnId === layout.column.id;
                    pooledCell.element.tabIndex = isActive ? 0 : -1;
                    if (isActive) pooledCell.element.setAttribute("data-active", "true");
                    else pooledCell.element.removeAttribute("data-active");
                    pooledCell.element.setAttribute("aria-readonly", String(!editable));
                    renderPooledCellContent(pooledCell, row, layout.column);
                }
            }
        }
    }

    function measureHorizontalViewportWidth(scrollbarWidth: number): number {
        const fractionalWidthOffset: number = horizontalViewport.getBoundingClientRect().width - horizontalViewport.offsetWidth;
        return Math.max(0, horizontalViewport.clientWidth + fractionalWidthOffset - scrollbarWidth);
    }

    function syncPool(synchronous: boolean = false): void {
        if (
            !mounted ||
            !horizontalViewport ||
            !verticalViewport ||
            !leftRowsLayer ||
            !rowsLayer ||
            !rightRowsLayer ||
            !rowContent ||
            !verticalSpacer ||
            !bodyOverlay ||
            !fullOverlay
        )
            return;
        const state: GridState<T> = grid.getState();
        const hasOverlay: boolean = state.overlay.type !== null;
        verticalViewport.style.display = hasOverlay ? "none" : "block";
        verticalViewport.style.overflowY = hasOverlay ? "hidden" : "auto";
        const scrollbarWidth: number = hasOverlay ? 0 : Math.max(0, verticalViewport.offsetWidth - verticalViewport.clientWidth);
        const width: number = measureHorizontalViewportWidth(scrollbarWidth);
        const headerHeight: number = grid.getState().headerRowHeight * (grid.getViewportData().headerRowCount + 1);
        const viewportHeight: number = horizontalViewport.clientHeight;
        const bodyHeight: number = Math.max(0, viewportHeight - headerHeight);
        const scrollTop: number = verticalViewport.scrollTop;
        const scrollLeft: number = horizontalViewport.scrollLeft;

        grid.setViewport({ width, height: viewportHeight, scrollTop, scrollLeft });
        currentScrollTop = scrollTop;

        const viewportData: ViewportData<T> = grid.getViewportData();
        const needsHorizontalScroll: boolean = viewportData.totalWidth > Math.ceil(width);
        horizontalViewport.style.overflowX = hasOverlay && state.overlay.blockScroll ? "hidden" : needsHorizontalScroll ? "auto" : "hidden";
        const autoViewportHeight: number = Math.min(viewportData.totalHeight + headerHeight, AUTO_HEIGHT_MAX);
        const verticalScrollportHeight: number = sizingMode === "auto" ? Math.min(viewportData.totalHeight, AUTO_HEIGHT_MAX - headerHeight) : bodyHeight;
        if (sizingMode === "auto") {
            horizontalViewport.style.height = `${autoViewportHeight}px`;
            horizontalViewport.style.minHeight = `${Math.min(headerHeight + minHeight * state.rowHeight, AUTO_HEIGHT_MAX)}px`;
        } else {
            horizontalViewport.style.height = "100%";
            horizontalViewport.style.minHeight = "";
        }
        const data: unknown[] = grid.getRows();
        const leftWidth: number = viewportData.pinnedLeftColumns.reduce((sum, item) => sum + item.width, 0);
        const rightWidth: number = viewportData.pinnedRightColumns.reduce((sum, item) => sum + item.width, 0);
        const scrollableWidth: number = Math.max(0, viewportData.totalWidth - leftWidth - rightWidth);
        const centerWidth: number = Math.max(scrollableWidth, width - leftWidth - rightWidth);
        const contentWidth: number = leftWidth + centerWidth + rightWidth;
        const rowHeight: string = `${bodyHeight}px`;

        layers.left.rowsLayer = leftRowsLayer;
        layers.left.columns = viewportData.pinnedLeftColumns;
        layers.left.originX = 0;
        layers.left.width = leftWidth;
        layers.center.rowsLayer = rowsLayer;
        layers.center.columns = viewportData.columns;
        layers.center.originX = leftWidth;
        layers.center.width = centerWidth;
        layers.right.rowsLayer = rightRowsLayer;
        layers.right.columns = viewportData.pinnedRightColumns;
        layers.right.originX = leftWidth + scrollableWidth;
        layers.right.width = rightWidth;
        centralRowsPane.className =
            viewportData.pinnedRightColumns.length > 0 ? "omnigrid-scrollable omnigrid-scrollable-has-pinned-right" : "omnigrid-scrollable";

        rowContent.style.display = "flex";
        rowContent.style.height = rowHeight;
        rowContent.style.width = `${contentWidth + scrollbarWidth}px`;
        for (const pane of [leftRowsPane, centralRowsPane, rightRowsPane]) {
            pane.style.height = rowHeight;
            pane.style.flexShrink = "0";
            pane.style.position = "relative";
        }
        leftRowsPane.style.width = `${leftWidth}px`;
        leftRowsPane.style.flexBasis = `${leftWidth}px`;
        leftRowsPane.style.left = "0";
        leftRowsPane.style.position = "sticky";
        leftRowsPane.style.top = "0";
        leftRowsPane.style.zIndex = "4";
        centralRowsPane.style.width = `${centerWidth}px`;
        centralRowsPane.style.flexBasis = `${centerWidth}px`;
        rightRowsPane.style.width = `${rightWidth}px`;
        rightRowsPane.style.flexBasis = `${rightWidth}px`;
        rightRowsPane.style.right = `${scrollbarWidth}px`;
        rightRowsPane.style.position = "sticky";
        rightRowsPane.style.top = "0";
        rightRowsPane.style.zIndex = "4";

        leftRowsLayer.style.height = rowHeight;
        leftRowsLayer.style.width = `${leftWidth}px`;
        rowsLayer.style.height = rowHeight;
        rowsLayer.style.width = `${centerWidth}px`;
        rightRowsLayer.style.height = rowHeight;
        rightRowsLayer.style.width = `${rightWidth}px`;
        verticalSpacer.style.height = `${viewportData.totalHeight}px`;
        verticalViewport.style.top = `${headerHeight}px`;
        verticalViewport.style.height = `${verticalScrollportHeight}px`;
        headerViewport.style.height = `${headerHeight}px`;
        headerViewport.style.width = `${contentWidth + scrollbarWidth}px`;

        syncHeader(viewportData, { leftWidth, centerWidth, rightWidth, scrollableWidth, contentWidth, scrollbarWidth });
        syncPoolLayer(layers.left, data, state, viewportData, scrollTop, synchronous);
        syncPoolLayer(layers.center, data, state, viewportData, scrollTop, synchronous);
        syncPoolLayer(layers.right, data, state, viewportData, scrollTop, synchronous);
        if (state !== lastRowClassState || options !== lastRowClassOptions) {
            for (const layer of [layers.left, layers.center, layers.right]) {
                for (const host of layer.pool?.getHosts() ?? []) {
                    const row: PooledRow<unknown> | undefined = boundRows.get(host);
                    if (row) updateRowClasses(host as HTMLElement, row);
                }
            }
            lastRowClassState = state;
            lastRowClassOptions = options;
        }
        const viewportRight: number = horizontalViewport.getBoundingClientRect().right;
        const rowPinnedCorrection: number = Math.max(0, viewportRight - rowContent.getBoundingClientRect().right);
        rightRowsPane.style.transform = rowPinnedCorrection > 0 ? `translateX(${rowPinnedCorrection}px)` : "";
        syncOverlay(state.overlay, headerHeight, scrollbarWidth);
    }

    function measureViewport(): void {
        if (!horizontalViewport || !verticalViewport) return;
        const state: GridState<T> = grid.getState();
        const hasOverlay: boolean = state.overlay.type !== null;
        verticalViewport.style.display = hasOverlay ? "none" : "block";
        const scrollbarWidth: number = hasOverlay ? 0 : Math.max(0, verticalViewport.offsetWidth - verticalViewport.clientWidth);
        const width: number = measureHorizontalViewportWidth(scrollbarWidth);
        const height: number = horizontalViewport.clientHeight;
        grid.setViewport({ width, height });
        syncPool();
    }

    function commitScroll(): void {
        frameId = 0;
        syncPool(true);
    }

    function handleScroll(): void {
        if (options.animateRows) cancelRowAnimations();
        const top: number = verticalViewport.scrollTop;
        const left: number = horizontalViewport.scrollLeft;
        const now: number = performance.now();
        lastScrollTime = now;
        const elapsed: number = Math.max(1, now - scrollSample.time);
        const velocity: number = Math.max(Math.abs(top - scrollSample.top), Math.abs(left - scrollSample.left)) / elapsed;
        const enteredFastScroll: boolean = velocity >= FAST_SCROLL_VELOCITY && scrollSample.velocity < FAST_SCROLL_VELOCITY;
        const largeJump: boolean =
            Math.abs(top - scrollSample.top) >= verticalViewport.clientHeight || Math.abs(left - scrollSample.left) >= horizontalViewport.clientWidth;
        scrollSample = { top, left, time: now, velocity };

        if (largeJump || enteredFastScroll) {
            if (frameId !== 0) {
                cancelAnimationFrame(frameId);
                frameId = 0;
            }
            commitScroll();
            return;
        }
        if (frameId === 0) frameId = requestAnimationFrame(commitScroll);
    }

    $effect(() => {
        gridState;
        options.overlayComponents;
        options.slotComponents;
        options.controlRenderers;
        if (mounted) {
            syncPool();
            syncSlots();
        }
    });

    $effect(() => {
        return grid.on("scrollTo", (position) => {
            verticalViewport.scrollTop = position.scrollTop;
            horizontalViewport.scrollLeft = position.scrollLeft;
        });
    });

    $effect(() => {
        return grid.on("cellsRefresh", ({ columnIds }) => {
            refreshVisibleCells(columnIds ? new Set<string>(columnIds) : undefined);
            syncActiveCellPresentation(grid.getState().activeCell);
        });
    });

    $effect(() => {
        if (!options.animateRows) cancelRowAnimations();
    });

    $effect(() => {
        controller.update(options);
    });

    $effect(() => {
        options.scale;
        options.plugins;
        style;
        className;
        if (mounted) synchronizeCssScale();
    });

    $effect(() => {
        const currentMode: GridSizingMode = sizingMode;
        const currentHeight: number | string | undefined = height;
        const currentStyle: SvelteGridStyle = style;
        const isMounted: boolean = mounted;
        if (currentMode === "fixed" && currentHeight === undefined) {
            throw new Error('OmniGrid requires the "height" prop when sizingMode is "fixed".');
        }
        if (!isMounted || currentMode !== "fill") {
            fillHeight = null;
            return;
        }

        const styleObjectHeight: string | number | undefined = typeof currentStyle === "string" ? undefined : currentStyle.height;
        if (styleObjectHeight !== undefined) {
            fillHeight = null;
            return;
        }
        if (typeof currentStyle === "string") {
            const styleProbe: HTMLDivElement = document.createElement("div");
            styleProbe.style.cssText = currentStyle;
            if (styleProbe.style.height.trim() !== "") {
                fillHeight = null;
                return;
            }
        }

        const parent: HTMLElement | null = rootElement?.parentElement ?? null;
        if (!parent) {
            fillHeight = FILL_ZERO_HEIGHT_FALLBACK;
            return;
        }

        const updateFillHeight = (observed: boolean): void => {
            const parentStyles: CSSStyleDeclaration = getComputedStyle(parent);
            const paddingTop: number = Number.parseFloat(parentStyles.paddingTop) || 0;
            const paddingBottom: number = Number.parseFloat(parentStyles.paddingBottom) || 0;
            const parentMinHeight: number = Number.parseFloat(parentStyles.minHeight) || 0;
            const parentHeight: number = parent.clientHeight;
            const parentContentHeight: number = Math.max(0, parent.clientHeight - paddingTop - paddingBottom);
            const layout: HTMLElement | null = rootElement?.querySelector(".omnigrid-layout") ?? null;
            const layoutHasMeasuredHeight: boolean = (layout?.clientHeight ?? 0) > 0;
            const parentHasDefinedHeight: boolean = hasBoundedFillHeight(parent);
            const isBounded: boolean = observed
                ? hasBoundedFillParentHeight(parentHasDefinedHeight, parent.style.height, parentMinHeight, parentHeight)
                : parentHasDefinedHeight && (parentHeight > 0 || parentMinHeight > 0);
            fillHeight = isBounded && parentContentHeight > 0 && layoutHasMeasuredHeight ? parentContentHeight : FILL_ZERO_HEIGHT_FALLBACK;
        };

        const parentObserver: ResizeObserver = new ResizeObserver(() => updateFillHeight(true));

        updateFillHeight(false);
        parentObserver.observe(parent, { box: "content-box" });
        return () => parentObserver.disconnect();
    });

    $effect(() => {
        const currentMode: GridSizingMode = sizingMode;
        const currentHeight: number | string | undefined = height;
        const currentMinHeight: number = minHeight;
        const currentStyle: SvelteGridStyle = style;
        const isMounted: boolean = mounted;
        if (isMounted) {
            currentMode;
            currentHeight;
            currentMinHeight;
            currentStyle;
            measureViewport();
        }
    });

    onMount(() => {
        mounted = true;
        const scaleObserver: MutationObserver = new MutationObserver(synchronizeCssScale);
        let scaleObserverTarget: HTMLElement | null = rootElement;
        while (scaleObserverTarget) {
            scaleObserver.observe(scaleObserverTarget, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
            scaleObserverTarget = scaleObserverTarget.parentElement;
        }
        synchronizeCssScale();
        let touchScrollStart: TouchScrollStart | null = null;
        const handleWheel = (event: WheelEvent): void => {
            const state: GridState<T> = grid.getState();
            if (state.overlay.type !== null) return;

            const deltaScale: number =
                event.deltaMode === WheelEvent.DOM_DELTA_LINE
                    ? state.rowHeight
                    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
                      ? verticalViewport.clientHeight
                      : 1;
            const deltaY: number = event.deltaY * deltaScale;
            const maxScrollTop: number = Math.max(0, verticalViewport.scrollHeight - verticalViewport.clientHeight);
            const nextScrollTop: number = Math.max(0, Math.min(maxScrollTop, verticalViewport.scrollTop + deltaY));
            if (nextScrollTop === verticalViewport.scrollTop) return;

            verticalViewport.scrollTop = nextScrollTop;
            if (event.deltaX !== 0) horizontalViewport.scrollLeft += event.deltaX * deltaScale;
            if (event.cancelable) event.preventDefault();
        };
        const handleTouchStart = (event: TouchEvent): void => {
            const touch: Touch | undefined = event.touches[0];
            if (!touch) return;
            touchScrollStart = {
                clientX: touch.clientX,
                clientY: touch.clientY,
                scrollTop: verticalViewport.scrollTop,
            };
        };
        const handleTouchMove = (event: TouchEvent): void => {
            const touch: Touch | undefined = event.touches[0];
            const start: TouchScrollStart | null = touchScrollStart;
            if (!touch || !start || grid.getState().overlay.type !== null) return;

            const deltaY: number = start.clientY - touch.clientY;
            const deltaX: number = start.clientX - touch.clientX;
            if (Math.abs(deltaY) <= Math.abs(deltaX)) return;

            const maxScrollTop: number = Math.max(0, verticalViewport.scrollHeight - verticalViewport.clientHeight);
            const nextScrollTop: number = Math.max(0, Math.min(maxScrollTop, start.scrollTop + deltaY));
            if (nextScrollTop === verticalViewport.scrollTop) return;

            verticalViewport.scrollTop = nextScrollTop;
            if (event.cancelable) event.preventDefault();
        };
        const clearTouchStart = (): void => {
            touchScrollStart = null;
        };

        scrollSample = {
            top: verticalViewport.scrollTop,
            left: horizontalViewport.scrollLeft,
            time: performance.now(),
            velocity: 0,
        };

        const tooltipPortal: HTMLDivElement = document.createElement("div");
        tooltipPortal.style.position = "fixed";
        tooltipPortal.style.top = "0";
        tooltipPortal.style.left = "0";
        tooltipPortal.style.width = "0";
        tooltipPortal.style.height = "0";
        tooltipPortal.style.overflow = "visible";
        tooltipPortal.style.zIndex = "2147483647";
        const tooltipElement: HTMLDivElement = document.createElement("div");
        tooltipElement.className = "omnigrid-cell-tooltip";
        tooltipElement.setAttribute("role", "tooltip");
        tooltipElement.style.display = "none";
        tooltipElement.style.left = "0";
        tooltipElement.style.top = "0";
        tooltipPortal.appendChild(tooltipElement);
        document.body.appendChild(tooltipPortal);

        const popupPortal: HTMLDivElement = document.createElement("div");
        popupPortal.style.position = "fixed";
        popupPortal.style.top = "0";
        popupPortal.style.left = "0";
        popupPortal.style.width = "0";
        popupPortal.style.height = "0";
        popupPortal.style.overflow = "visible";
        popupPortal.style.zIndex = "2147483647";
        const popupElement: HTMLDivElement = document.createElement("div");
        popupElement.style.display = "none";
        popupPortal.appendChild(popupElement);
        document.body.appendChild(popupPortal);

        const popupControlSnippetDisposers: Set<() => void> = new Set();
        const popupControlDisposers: Set<() => void> = new Set();
        const registerPopupControlCleanup = (dispose: () => void): void => {
            popupControlDisposers.add(dispose);
        };
        let tooltipSnippet: MountedSnippet<SvelteCellTooltipParams> | null = null;
        let tooltipSnippetDefinition: Snippet<[SvelteCellTooltipParams]> | null = null;
        let activeTooltipContainer: HTMLElement | null = null;
        let activeHoverTarget: HTMLElement | null = null;
        let popupListenersAttached: boolean = false;

        function mountPopupControlSnippet(target: HTMLElement, snippet: Snippet<[SvelteControlRendererParams]>, params: SvelteControlRendererParams): void {
            const mountedSnippet: MountedSnippet<SvelteControlRendererParams> = mountSnippet(target, snippet, params);
            const dispose: () => void = () => {
                mountedSnippet.dispose();
                popupControlSnippetDisposers.delete(dispose);
            };
            popupControlSnippetDisposers.add(dispose);
        }

        function disposeTooltipSnippet(): void {
            tooltipSnippet?.dispose();
            tooltipSnippet = null;
            tooltipSnippetDefinition = null;
        }

        function dismissTooltip(): void {
            if (!activeTooltipContainer && tooltipElement.style.display === "none") return;
            activeTooltipContainer = null;
            activeHoverTarget = null;
            disposeTooltipSnippet();
            tooltipElement.replaceChildren();
            tooltipElement.style.display = "none";
        }

        function copyThemeVariables(portal: HTMLElement): void {
            const computed: CSSStyleDeclaration = getComputedStyle(rootElement);
            for (let index: number = 0; index < computed.length; index += 1) {
                const property: string = computed.item(index);
                if (property.startsWith("--omnigrid-")) {
                    portal.style.setProperty(property, computed.getPropertyValue(property));
                }
            }
        }

        const validationTooltipPortal: HTMLDivElement = document.createElement("div");
        validationTooltipPortal.style.position = "fixed";
        validationTooltipPortal.style.top = "0";
        validationTooltipPortal.style.left = "0";
        validationTooltipPortal.style.width = "0";
        validationTooltipPortal.style.height = "0";
        validationTooltipPortal.style.overflow = "visible";
        validationTooltipPortal.style.zIndex = "2147483647";
        const validationTooltip: HTMLDivElement = document.createElement("div");
        validationTooltip.className = "omnigrid-cell-tooltip";
        validationTooltip.setAttribute("role", "tooltip");
        validationTooltip.style.display = "none";
        validationTooltip.style.left = "0";
        validationTooltip.style.top = "0";
        validationTooltipPortal.appendChild(validationTooltip);
        document.body.appendChild(validationTooltipPortal);
        let validationAnchor: HTMLElement | null = null;
        const validationTooltipId: string = `omnigrid-validation-${Math.random().toString(36).slice(2)}`;

        const positionValidationTooltip = (): void => {
            const anchor: HTMLElement | null = validationAnchor;
            if (!anchor?.isConnected || validationTooltip.style.display === "none") return;
            const anchorRect: DOMRect = anchor.getBoundingClientRect();
            const tooltipRect: DOMRect = validationTooltip.getBoundingClientRect();
            const belowTop: number = anchorRect.bottom + 6;
            const top: number = belowTop + tooltipRect.height <= window.innerHeight - 8 ? belowTop : Math.max(8, anchorRect.top - tooltipRect.height - 6);
            validationTooltip.style.left = `${Math.max(8, Math.min(anchorRect.left, window.innerWidth - tooltipRect.width - 8))}px`;
            validationTooltip.style.top = `${top}px`;
        };

        showValidationTooltip = (anchor: HTMLElement, message: string): void => {
            validationAnchor = anchor;
            copyThemeVariables(validationTooltipPortal);
            validationTooltip.textContent = message;
            validationTooltip.style.display = "block";
            anchor.querySelector<HTMLElement>(".omnigrid-cell-editor-control")?.setAttribute("aria-describedby", validationTooltipId);
            positionValidationTooltip();
        };

        hideValidationTooltip = (anchor?: HTMLElement): void => {
            if (anchor && validationAnchor !== anchor) return;
            validationAnchor?.querySelector<HTMLElement>(".omnigrid-cell-editor-control")?.removeAttribute("aria-describedby");
            validationAnchor = null;
            validationTooltip.replaceChildren();
            validationTooltip.style.display = "none";
        };

        function renderTooltipContent(
            text: string,
            context: SvelteCellTooltipRenderContext,
            renderer: SvelteCellTooltipRenderer | undefined,
            className: string | undefined,
        ): void {
            tooltipElement.className = ["omnigrid-cell-tooltip", className].filter(Boolean).join(" ");
            const rendered: unknown = renderer ? renderer(text, context) : text;
            if (isSnippet<SvelteCellTooltipParams>(rendered)) {
                const params: SvelteCellTooltipParams = { text, context };
                if (tooltipSnippet && tooltipSnippetDefinition === rendered) {
                    tooltipSnippet.update(rendered, params);
                } else {
                    disposeTooltipSnippet();
                    tooltipElement.replaceChildren();
                    tooltipSnippet = mountSnippet(tooltipElement, rendered, params);
                    tooltipSnippetDefinition = rendered;
                }
                return;
            }

            disposeTooltipSnippet();
            setContent(tooltipElement, rendered);
        }

        function positionTooltip(
            text: string,
            anchorRect: DOMRect,
            pointer: { clientX: number; clientY: number },
            source: SvelteCellTooltipRenderContext["source"],
            columnId: string | undefined,
            renderer: SvelteCellTooltipRenderer | undefined,
            className: string | undefined,
        ): void {
            let placement: SvelteCellTooltipRenderContext["placement"] = "bottom";
            let context: SvelteCellTooltipRenderContext = { anchorRect, pointer, source, columnId, placement };
            renderTooltipContent(text, context, renderer, className);
            let rect: DOMRect = tooltipElement.getBoundingClientRect();
            const belowTop: number = anchorRect.bottom + 6;
            placement = belowTop + rect.height <= window.innerHeight - 8 ? "bottom" : "top";
            if (placement === "top") {
                context = { anchorRect, pointer, source, columnId, placement };
                renderTooltipContent(text, context, renderer, className);
                rect = tooltipElement.getBoundingClientRect();
            }

            const left: number = Math.max(8, Math.min(anchorRect.left, window.innerWidth - rect.width - 8));
            const top: number = placement === "bottom" ? belowTop : Math.max(8, anchorRect.top - rect.height - 6);
            tooltipElement.style.left = `${left}px`;
            tooltipElement.style.top = `${top}px`;
            tooltipElement.dataset.placement = placement;
            tooltipElement.style.setProperty("--omnigrid-tooltip-arrow-x", `${Math.max(8, Math.min(pointer.clientX - left, rect.width - 8))}px`);
            tooltipElement.style.setProperty("--omnigrid-tooltip-arrow-y", placement === "bottom" ? "0px" : `${rect.height}px`);
        }

        const handlePointerOver = (event: PointerEvent): void => {
            if (!(event.target instanceof Element)) return;
            const cellContainer: HTMLElement | null = event.target.closest<HTMLElement>('[role="gridcell"], [role="columnheader"]');
            if (!cellContainer || !rootElement.contains(cellContainer)) {
                dismissTooltip();
                return;
            }
            if (activeTooltipContainer === cellContainer) {
                if (!activeHoverTarget?.contains(event.target)) dismissTooltip();
                return;
            }

            const isCell: boolean = cellContainer.getAttribute("role") === "gridcell";
            const content: HTMLElement | null = isCell
                ? cellContainer.querySelector<HTMLElement>(".omnigrid-cell-content")
                : (cellContainer.querySelector<HTMLElement>(".omnigrid-header-label") ?? cellContainer);
            if (!content || (!isCell && !content.contains(event.target))) {
                dismissTooltip();
                return;
            }
            const nestedTruncation: HTMLElement | null = isCell ? content.querySelector<HTMLElement>(".omnigrid-cell-truncated") : null;
            const overflowTarget: HTMLElement | null =
                nestedTruncation && isOverflowed(nestedTruncation) ? nestedTruncation : isOverflowed(content) ? content : null;
            const text: string = content.textContent ?? "";
            if (!overflowTarget || !text.trim()) {
                dismissTooltip();
                return;
            }

            const columnId: string | undefined = isCell ? cellContainer.dataset.columnId : undefined;
            const columnOptions: CellTooltipOptions | undefined = isCell && columnId ? getColumnTooltipOptions(columnId) : undefined;
            const renderer: SvelteCellTooltipRenderer | undefined = columnOptions?.renderer ?? options.cellTooltipRenderer;
            const tooltipClassName: string | undefined = columnOptions?.className ?? options.cellTooltipClassName;
            const anchorRect: DOMRect = overflowTarget.getBoundingClientRect();
            const pointer: { clientX: number; clientY: number } = { clientX: event.clientX, clientY: event.clientY };
            activeTooltipContainer = cellContainer;
            activeHoverTarget = overflowTarget;
            copyThemeVariables(tooltipPortal);
            tooltipElement.style.display = "block";
            positionTooltip(text, anchorRect, pointer, isCell ? "cell" : "header", columnId, renderer, tooltipClassName);
        };

        const handlePointerOut = (event: PointerEvent): void => {
            if (!activeTooltipContainer || !(event.target instanceof Node) || !activeTooltipContainer.contains(event.target)) return;
            if (event.relatedTarget instanceof Node && activeTooltipContainer.contains(event.relatedTarget)) return;
            dismissTooltip();
        };

        function popupFocusPath(active: Element): number[] {
            const path: number[] = [];
            let current: Node | null = active;
            while (current && current !== popupElement) {
                const parent: Node | null = current.parentNode;
                if (!parent) return [];
                const index: number = Array.from(parent.childNodes).findIndex((child: ChildNode) => child === current);
                if (index < 0) return [];
                path.unshift(index);
                current = parent;
            }
            return current === popupElement ? path : [];
        }

        function syncPopup(popup: UIPopupDescriptor | null): void {
            for (const dispose of popupControlSnippetDisposers) dispose();
            popupControlSnippetDisposers.clear();
            for (const dispose of popupControlDisposers) dispose();
            popupControlDisposers.clear();
            if (!popup) {
                detachPopupListeners();
                popupElement.replaceChildren();
                popupElement.style.display = "none";
                return;
            }
            attachPopupListeners();

            const active: Element | null = document.activeElement;
            const focusIsInPopup: boolean = active instanceof HTMLElement && popupElement.contains(active);
            const focusId: string | undefined =
                focusIsInPopup && active instanceof HTMLElement ? active.dataset.omnigridControlId || active.id || undefined : undefined;
            const focusPath: number[] = focusIsInPopup && active ? popupFocusPath(active) : [];
            const selectionStart: number | null =
                active instanceof HTMLInputElement && (active.type === "text" || active.type === "search") ? active.selectionStart : null;
            const selectionEnd: number | null =
                active instanceof HTMLInputElement && (active.type === "text" || active.type === "search") ? active.selectionEnd : null;
            const scrollTop: number = popupElement.scrollTop;
            const scrollLeft: number = popupElement.scrollLeft;

            popupElement.replaceChildren();
            popupElement.className = ["omnigrid-popup", popup.className].filter(Boolean).join(" ");
            popupElement.setAttribute("role", "dialog");
            popupElement.setAttribute("aria-label", popup.title ?? popup.id);
            popupElement.dataset.omnigridPopupId = popup.id;
            if (popup.title) {
                const title: HTMLDivElement = document.createElement("div");
                title.className = "omnigrid-popup-title";
                title.textContent = popup.title;
                popupElement.appendChild(title);
            }

            const context: SlotRenderContext<T> = { api: grid, state: grid.getState() };
            for (const control of popup.controls) {
                const node: Node | null = materializeSlotContent(
                    control,
                    context,
                    grid,
                    {},
                    options.controlRenderers,
                    mountPopupControlSnippet,
                    undefined,
                    registerPopupControlCleanup,
                );
                if (node) popupElement.appendChild(node);
            }

            copyThemeVariables(popupPortal);
            popupElement.style.display = "flex";
            popupElement.style.position = "fixed";
            popupElement.style.transform = "none";
            const rootRect: DOMRect = rootElement.getBoundingClientRect();
            const minLeft: number = rootRect.left + 8;
            const maxRight: number = rootRect.right - 8;
            const availableWidth: number = Math.max(0, maxRight - minLeft);
            popupElement.style.maxWidth = `${availableWidth}px`;
            popupElement.style.minWidth = `${Math.min(200, availableWidth)}px`;
            const rect: DOMRect = popupElement.getBoundingClientRect();
            let left: number;
            let top: number;
            if (popup.anchor) {
                const anchorWidth: number = popup.anchor.width ?? 0;
                const anchorHeight: number = popup.anchor.height ?? 0;
                const rightAlignedLeft: number = popup.anchor.x + anchorWidth - rect.width;
                const defaultLeft: number = popup.placement === "bottom-end" ? rightAlignedLeft : popup.anchor.x;
                const desiredLeft: number = defaultLeft + rect.width > maxRight || defaultLeft < minLeft ? rightAlignedLeft : defaultLeft;
                const maxLeft: number = Math.max(minLeft, maxRight - rect.width);
                left = Math.min(Math.max(desiredLeft, minLeft), maxLeft);
                top = popup.anchor.y + anchorHeight;
            } else {
                left = rootRect.left + (rootRect.width - rect.width) / 2;
                top = rootRect.top + (rootRect.height - rect.height) / 2;
            }
            popupElement.style.left = `${left}px`;
            popupElement.style.top = `${top}px`;
            popupElement.scrollTop = scrollTop;
            popupElement.scrollLeft = scrollLeft;

            if (focusIsInPopup) {
                const focusable: HTMLElement[] = Array.from(popupElement.querySelectorAll<HTMLElement>("input, button, select, textarea, [tabindex]"));
                let restored: HTMLElement | undefined = focusId
                    ? focusable.find((element) => element.dataset.omnigridControlId === focusId || element.id === focusId)
                    : undefined;
                if (!restored && focusPath.length > 0) {
                    let target: Node = popupElement;
                    let pathResolved: boolean = true;
                    for (const index of focusPath) {
                        const child: Node | null = target.childNodes.item(index);
                        if (!child) {
                            pathResolved = false;
                            break;
                        }
                        target = child;
                    }
                    if (pathResolved && target instanceof HTMLElement && popupElement.contains(target)) restored = target;
                }
                if (restored) {
                    restored.focus({ preventScroll: true });
                    if (
                        restored instanceof HTMLInputElement &&
                        selectionStart !== null &&
                        selectionEnd !== null &&
                        (restored.type === "text" || restored.type === "search")
                    ) {
                        restored.setSelectionRange(selectionStart, selectionEnd);
                    }
                }
            }
        }

        const handlePopupScroll = (event: Event): void => {
            const target: EventTarget | null = event.target;
            if (target instanceof Node && popupElement.contains(target)) return;
            if (target instanceof Element && target.closest("[data-omnigrid-filter-trigger], [data-omnigrid-nested-popup]")) return;
            grid.closePopup();
        };

        const handlePopupPointerDown = (event: PointerEvent): void => {
            const popup: UIPopupDescriptor | null = grid.getPopup();
            if (!popup || popup.closeOnOutsideClick === false) return;
            if (event.target instanceof Element && event.target.closest("[data-omnigrid-filter-trigger], [data-omnigrid-nested-popup]")) {
                return;
            }
            if (event.target instanceof Node && !popupElement.contains(event.target)) grid.closePopup();
        };

        const handlePopupKeyDown = (event: KeyboardEvent): void => {
            const popup: UIPopupDescriptor | null = grid.getPopup();
            if (popup && popup.closeOnEscape !== false && event.key === "Escape") grid.closePopup();
        };

        function attachPopupListeners(): void {
            if (popupListenersAttached) return;
            popupListenersAttached = true;
            document.addEventListener("scroll", handlePopupScroll, { capture: true, passive: true });
            window.addEventListener("scroll", handlePopupScroll, { passive: true });
            document.addEventListener("pointerdown", handlePopupPointerDown);
            document.addEventListener("keydown", handlePopupKeyDown);
        }

        function detachPopupListeners(): void {
            if (!popupListenersAttached) return;
            popupListenersAttached = false;
            document.removeEventListener("scroll", handlePopupScroll, true);
            window.removeEventListener("scroll", handlePopupScroll);
            document.removeEventListener("pointerdown", handlePopupPointerDown);
            document.removeEventListener("keydown", handlePopupKeyDown);
        }

        const unsubscribePopup: () => void = grid.on("popupChange", syncPopup);
        refreshPopup = () => syncPopup(grid.getPopup());
        refreshPopup();

        rootElement.addEventListener("pointerover", handlePointerOver);
        rootElement.addEventListener("pointerout", handlePointerOut);
        const handleResizePointerDown = (event: PointerEvent): void => {
            const target: EventTarget | null = event.target;
            if (!(target instanceof Element)) return;
            const handle: HTMLElement | null = target.closest<HTMLElement>(".omnigrid-column-resize-handle");
            const columnId: string | undefined = handle?.closest<HTMLElement>(".omnigrid-header-cell")?.dataset.columnId;
            if (!handle || !columnId) return;
            rootElement.dataset.omnigridResizingColumn = columnId;
            handle.classList.add("omnigrid-column-resize-handle-active");
        };
        const clearResizeIndicator = (): void => {
            delete rootElement.dataset.omnigridResizingColumn;
            for (const handle of rootElement.querySelectorAll<HTMLElement>(".omnigrid-column-resize-handle-active")) {
                handle.classList.remove("omnigrid-column-resize-handle-active");
            }
        };
        rootElement.addEventListener("pointerdown", handleResizePointerDown, true);
        document.addEventListener("pointerup", clearResizeIndicator);
        document.addEventListener("pointercancel", clearResizeIndicator);
        rootElement.addEventListener("scroll", dismissTooltip, { capture: true, passive: true });
        rootElement.addEventListener("scroll", positionValidationTooltip, { capture: true, passive: true });
        window.addEventListener("scroll", dismissTooltip, true);
        window.addEventListener("scroll", positionValidationTooltip, true);
        window.addEventListener("resize", dismissTooltip);
        window.addEventListener("resize", positionValidationTooltip);
        horizontalViewport.addEventListener("wheel", handleWheel, { passive: false });
        horizontalViewport.addEventListener("touchstart", handleTouchStart, { passive: true });
        horizontalViewport.addEventListener("touchmove", handleTouchMove, { passive: false });
        horizontalViewport.addEventListener("touchend", clearTouchStart);
        horizontalViewport.addEventListener("touchcancel", clearTouchStart);

        const observer: ResizeObserver = new ResizeObserver(measureViewport);
        observer.observe(horizontalViewport);
        observer.observe(verticalViewport);
        measureViewport();
        syncSlots();
        onGridReady?.(grid);

        return () => {
            mounted = false;
            scaleObserver.disconnect();
            observer.disconnect();
            unsubscribePopup();
            detachPopupListeners();
            refreshPopup = null;
            rootElement.removeEventListener("pointerover", handlePointerOver);
            rootElement.removeEventListener("pointerout", handlePointerOut);
            rootElement.removeEventListener("pointerdown", handleResizePointerDown, true);
            document.removeEventListener("pointerup", clearResizeIndicator);
            document.removeEventListener("pointercancel", clearResizeIndicator);
            rootElement.removeEventListener("scroll", dismissTooltip, true);
            rootElement.removeEventListener("scroll", positionValidationTooltip, true);
            window.removeEventListener("scroll", dismissTooltip, true);
            window.removeEventListener("scroll", positionValidationTooltip, true);
            window.removeEventListener("resize", dismissTooltip);
            window.removeEventListener("resize", positionValidationTooltip);
            horizontalViewport.removeEventListener("wheel", handleWheel);
            horizontalViewport.removeEventListener("touchstart", handleTouchStart);
            horizontalViewport.removeEventListener("touchmove", handleTouchMove);
            horizontalViewport.removeEventListener("touchend", clearTouchStart);
            horizontalViewport.removeEventListener("touchcancel", clearTouchStart);
            dismissTooltip();
            hideValidationTooltip?.();
            showValidationTooltip = null;
            hideValidationTooltip = null;
            validationTooltipPortal.remove();
            tooltipPortal.remove();
            popupElement.replaceChildren();
            for (const dispose of popupControlSnippetDisposers) dispose();
            popupControlSnippetDisposers.clear();
            for (const dispose of popupControlDisposers) dispose();
            popupControlDisposers.clear();
            popupPortal.remove();
            if (frameId !== 0) cancelAnimationFrame(frameId);
            if (heightFlushFrameId !== 0) cancelAnimationFrame(heightFlushFrameId);
            if (anchorFlushTimerId !== 0) window.clearTimeout(anchorFlushTimerId);
            heightFlushFrameId = 0;
            anchorFlushTimerId = 0;
            pendingHeightCount = 0;
            pendingHeightCorrection = 0;
            pendingAnchorCorrection = 0;
            for (const layer of [layers.left, layers.center, layers.right]) destroyPoolLayer(layer);
            disposeOverlaySnippet();
            for (const dispose of slotSnippetDisposers) dispose();
            slotSnippetDisposers.clear();
            for (const dispose of slotControlDisposers) dispose();
            slotControlDisposers.clear();
            bodyOverlay.replaceChildren();
            fullOverlay.replaceChildren();
            for (const dispose of activeSnippetDisposers) dispose();
            headerSnippetMounts = [];
            for (const dispose of headerExtensionSnippetDisposers) dispose();
            headerExtensionSnippetDisposers.clear();
            for (const dispose of headerExtensionControlDisposers) dispose();
            headerExtensionControlDisposers.clear();
        };
    });
</script>

<div
    bind:this={rootElement}
    class={[
        "omnigrid-root",
        "omnigrid-adapter-svelte",
        className,
        suppressColumnBorders && "omnigrid-no-column-borders",
        suppressRowHoverHighlight && "omnigrid-no-row-hover",
    ]}
    style={rootStyle}
>
    <div class="omnigrid-layout" style={layoutStyle}>
        <div bind:this={topSlot} class="omnigrid-slot omnigrid-slot-top" style="display: none;"></div>
        <div class="omnigrid-layout-body" style="min-height: 0;">
            <div bind:this={leftSlot} class="omnigrid-slot omnigrid-slot-left" style="display: none;"></div>
            <div
                bind:this={viewportContainer}
                class="omnigrid-viewport-container"
                style="flex: 1 1 0; min-height: 0; min-width: 0; position: relative; width: 100%;"
            >
                <div
                    bind:this={horizontalViewport}
                    class="omnigrid-horizontal-viewport"
                    data-horizontal-scroll-viewport="true"
                    role="grid"
                    aria-label={ariaLabel}
                    aria-rowcount={grid.getRows().length +
                        grid.getViewportData().pinnedBottomRows.filter((item) => item.row.totalKind === "grand").length +
                        grid.getViewportData().headerRowCount +
                        1}
                    aria-colcount={getVisibleNavigationColumns().length}
                    onscroll={handleScroll}
                >
                    <div bind:this={headerViewport} class="omnigrid-header-viewport" role="rowgroup">
                        <div bind:this={headerRow} class="omnigrid-header-stack">
                            <div bind:this={leftHeaderPane}></div>
                            <div bind:this={centralHeaderPane}></div>
                            <div bind:this={rightHeaderPane}></div>
                            <div bind:this={headerScrollbarCap} aria-hidden="true"></div>
                        </div>
                    </div>
                    <div bind:this={rowContent} data-row-content="true" role="rowgroup">
                        <div bind:this={leftRowsPane} class="omnigrid-pinned omnigrid-pinned-left">
                            <div bind:this={leftRowsLayer} data-pool-layer="true" data-pool-layer-name="left" role="rowgroup"></div>
                        </div>
                        <div bind:this={centralRowsPane} class="omnigrid-scrollable">
                            <div bind:this={rowsLayer} data-pool-layer="true" data-pool-layer-name="center" role="rowgroup"></div>
                        </div>
                        <div bind:this={rightRowsPane} class="omnigrid-pinned omnigrid-pinned-right">
                            <div bind:this={rightRowsLayer} data-pool-layer="true" data-pool-layer-name="right" role="rowgroup"></div>
                        </div>
                    </div>
                </div>
                <div bind:this={bodyTopSlot} class="omnigrid-slot omnigrid-slot-bodyTop" style="display: none;"></div>
                <div bind:this={bodyBottomSlot} class="omnigrid-slot omnigrid-slot-bodyBottom" style="display: none;"></div>
                <div bind:this={bodyOverlay} class="omnigrid-overlay omnigrid-overlay-body" role="status" aria-live="polite" style="display: none;"></div>
                <div
                    bind:this={verticalViewport}
                    class="omnigrid-vertical-scrollport"
                    data-scroll-viewport="true"
                    data-vertical-scroll-viewport="true"
                    aria-hidden="true"
                    onscroll={handleScroll}
                >
                    <div bind:this={verticalSpacer} aria-hidden="true"></div>
                </div>
            </div>
            <div bind:this={rightSlot} class="omnigrid-slot omnigrid-slot-right" style="display: none;"></div>
        </div>
        <div bind:this={bottomSlot} class="omnigrid-slot omnigrid-slot-bottom" style="display: none;"></div>
        <div bind:this={fullOverlay} class="omnigrid-overlay omnigrid-overlay-full" role="status" aria-live="polite" style="display: none;"></div>
    </div>
</div>

<style>
    .omnigrid-horizontal-viewport {
        height: 100%;
        min-height: 0;
        min-width: 0;
        overflow-x: auto;
        overflow-y: hidden;
        position: relative;
        touch-action: pan-x;
    }

    .omnigrid-header-viewport {
        position: relative;
        z-index: 1;
    }

    .omnigrid-header-stack {
        height: 100%;
        overflow: visible;
        position: relative;
    }

    .omnigrid-header-group-cell {
        font-weight: 600;
    }

    .omnigrid-header-cell {
        height: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    :global([role="columnheader"]) {
        align-items: center;
        display: flex;
        padding: 0 calc(12px * var(--omnigrid-scale, 1));
    }

    [data-row-content="true"] {
        position: relative;
    }

    [data-pool-layer="true"] {
        overflow: hidden;
        position: relative;
        transform: translateZ(0);
        will-change: transform;
    }

    .omnigrid-vertical-scrollport {
        bottom: 0;
        overflow-x: hidden;
        overflow-y: auto;
        position: absolute;
        right: 0;
        scrollbar-gutter: auto;
        width: 16px;
        z-index: 5;
    }
</style>
