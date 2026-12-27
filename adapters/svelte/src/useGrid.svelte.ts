import { Grid } from "@omnigrid/core";
import { inferColumns, isColumnGroup } from "@omnigrid/core";
import type {
    ColumnDef,
    ColumnLeafDef,
    GridOptions,
    GridState,
} from "@omnigrid/core";

/**
 * Reactive core-grid state owned by a Svelte component.
 *
 * @api
 */
export interface UseGridResult<T> {
    /** Core API instance for imperative grid operations. @api */
    grid: Grid<T>;
    /** Reactive structural snapshot; scroll-only changes do not update it. @api */
    readonly state: GridState<T>;
    /** Applies changed option references to the existing core instance. @api */
    update(options: GridOptions<T>): void;
}

/**
 * Creates one core grid instance and exposes structural state as Svelte 5
 * reactive state. Changed option references can be applied with `update`;
 * scroll updates must continue through the grid and DOM pool imperatively.
 *
 * @param options - Initial core grid options.
 * @returns The core instance and its reactive structural snapshot.
 * @api
 */
export function useGrid<T>(options: GridOptions<T>): UseGridResult<T> {
    const grid: Grid<T> = new Grid(options);
    let state: GridState<T> = $state.raw<GridState<T>>(grid.getState());
    let lastPlugins: GridOptions<T>["plugins"] = options.plugins;
    let lastData: GridOptions<T>["data"] = options.data;
    let lastColumns: GridOptions<T>["columns"] = options.columns;
    let lastDefaultColumnDef: GridOptions<T>["defaultColumnDef"] = options.defaultColumnDef;
    let lastFilterModel: GridOptions<T>["filterModel"] = options.filterModel;
    let lastRowHeight: GridOptions<T>["rowHeight"] = options.rowHeight;
    let lastHeaderRowHeight: GridOptions<T>["headerRowHeight"] = options.headerRowHeight;
    let lastScale: GridOptions<T>["scale"] = options.scale;
    let lastLoading: GridOptions<T>["loading"] = options.loading;
    let lastEditable: GridOptions<T>["editable"] = options.editable;
    let loadingInitialized: boolean = false;
    const autoColumnIds: Set<string> = new Set(
        options.columns === undefined
            ? inferColumns(grid.getState().data, options.getColumnHeader).map((column) => column.id)
            : [],
    );
    const unsubscribe: () => void = grid.subscribe(() => {
        if (!grid.isDestroyed()) state = grid.getState();
    });

    function update(nextOptions: GridOptions<T>): void {
        if (grid.isDestroyed()) return;

        if (nextOptions.plugins !== lastPlugins) {
            lastPlugins = nextOptions.plugins;
            grid.setPlugins(nextOptions.plugins);
        }

        if (nextOptions.data !== lastData) {
            lastData = nextOptions.data;
            grid.setData(nextOptions.data ?? []);
            if (lastColumns === undefined && autoColumnIds.size === 0 && grid.getState().data.length > 0) {
                inferColumns(grid.getState().data, nextOptions.getColumnHeader).forEach((column) =>
                    autoColumnIds.add(column.id),
                );
            }
        }

        const previousColumns: ColumnDef<T>[] = lastColumns ?? [];
        const nextColumns: ColumnDef<T>[] = nextOptions.columns ?? [];
        const columnsChanged: boolean =
            previousColumns.length !== nextColumns.length ||
            previousColumns.some((column, index) => column !== nextColumns[index]);
        const defaultColumnDefChanged: boolean = lastDefaultColumnDef !== nextOptions.defaultColumnDef;
        if (columnsChanged || defaultColumnDefChanged) {
            const previousColumnsWereAuto: boolean = lastColumns === undefined;
            lastColumns = nextOptions.columns;
            lastDefaultColumnDef = nextOptions.defaultColumnDef;

            const current: ColumnDef<T>[] = grid.getState().columns;
            const currentById: Map<string, ColumnDef<T>> = new Map(
                current.map((column): [string, ColumnDef<T>] => [column.id, column]),
            );
            const merged: ColumnDef<T>[] = [];
            current.forEach((currentColumn) => {
                const userColumn: ColumnDef<T> | undefined = nextColumns.find(
                    (column) => column.id === currentColumn.id,
                );
                if (!userColumn) {
                    if (!previousColumnsWereAuto || !autoColumnIds.has(currentColumn.id)) merged.push(currentColumn);
                    return;
                }

                const enriched: ColumnDef<T> = { ...userColumn };
                if (userColumn.headerRenderer === undefined && currentColumn.headerRenderer !== undefined) {
                    enriched.headerRenderer = currentColumn.headerRenderer;
                }
                if (!isColumnGroup(enriched) && !isColumnGroup(currentColumn) && !isColumnGroup(userColumn)) {
                    const leaf: ColumnLeafDef<T> = enriched as ColumnLeafDef<T>;
                    const currentLeaf: ColumnLeafDef<T> = currentColumn as ColumnLeafDef<T>;
                    const userLeaf: ColumnLeafDef<T> = userColumn as ColumnLeafDef<T>;
                    if (userLeaf.sortable === undefined) leaf.sortable = currentLeaf.sortable;
                    if (userLeaf.sortState === undefined) leaf.sortState = currentLeaf.sortState;
                    if (userLeaf.sortIndex === undefined) leaf.sortIndex = currentLeaf.sortIndex;
                }
                merged.push(enriched);
            });
            nextColumns.forEach((column) => {
                if (!currentById.has(column.id)) merged.push(column);
            });
            grid.setColumns(merged, nextOptions.defaultColumnDef);
        }

        if (nextOptions.filterModel !== lastFilterModel) {
            lastFilterModel = nextOptions.filterModel;
            if (nextOptions.filterModel) grid.setFilterModel(nextOptions.filterModel);
        }
        if (nextOptions.rowHeight !== lastRowHeight) {
            lastRowHeight = nextOptions.rowHeight;
            grid.setMetrics({ rowHeight: nextOptions.rowHeight });
        }
        if (nextOptions.headerRowHeight !== lastHeaderRowHeight) {
            lastHeaderRowHeight = nextOptions.headerRowHeight;
            grid.setMetrics({ headerRowHeight: nextOptions.headerRowHeight ?? null });
        }
        if (nextOptions.scale !== lastScale) {
            lastScale = nextOptions.scale;
            grid.setMetrics({ scale: nextOptions.scale });
        }
        if (nextOptions.loading !== lastLoading || !loadingInitialized) {
            lastLoading = nextOptions.loading;
            loadingInitialized = true;
            if (nextOptions.loading !== undefined) grid.setLoading(!!nextOptions.loading);
        }
        if (nextOptions.editable !== lastEditable) {
            lastEditable = nextOptions.editable;
            grid.setEditable(nextOptions.editable);
        }
    }

    $effect(() => {
        return () => {
            unsubscribe();
            if (!grid.isDestroyed()) grid.destroy();
        };
    });

    return {
        grid,
        update,
        get state(): GridState<T> {
            return state;
        },
    };
}
