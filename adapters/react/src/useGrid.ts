import type { ColumnDef as CoreColumnDef, ColumnLeafDef, GridOptions, GridState, ViewportData } from '@omnigrid/core';
import { inferColumns, isColumnGroup } from '@omnigrid/core';
import { Grid } from '@omnigrid/core';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { UseGridResult } from "./types.js";
import type { ReactGridOptions } from "./reactColumnDef.js";

/**
 * Binds the Grid instance from @omnigrid/core to the React lifecycle.
 *
 * NOTE on the destroyed incident:
 * Do NOT add `return () => grid.destroy()` in the effect cleanup!
 * In dev mode React.StrictMode runs: mount → cleanup → mount.
 * If cleanup destroys the grid, the second mount (grid.setData) will throw
 * "Grid has been destroyed". To prevent this:
 *   - destroy() is NOT called automatically (the grid lifecycle is managed
 *     by the core user, not React);
 *   - all grid access is guarded by grid.isDestroyed().
 *
 * Subscription model:
 * The grid Store only notifies on structural changes (data, columns,
 * dimensions). Scroll-only updates (scrollTop / scrollLeft) bypass the Store
 * entirely, so useSyncExternalStore does NOT trigger a React re-render on
 * every scroll frame. The DOM Pool handles scroll imperatively.
 */
export function useGrid<T>(options: ReactGridOptions<T>): UseGridResult<T> {
    // Lazy initializer is intentionally avoided: React.StrictMode may call it
    // twice, which would register plugins twice.
    const gridRef = useRef<Grid<T> | null>(null);
    if (!gridRef.current) gridRef.current = new Grid(options);
    const grid = gridRef.current;

    const subscribe = useCallback(
        (listener: () => void) => grid.subscribe(listener),
        [grid],
    );
    const getSnapshot = useCallback(() => grid.getState(), [grid]);
    const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

    const autoColumnIdsRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        if (options.columns !== undefined || autoColumnIdsRef.current.size > 0 || state.data.length === 0) return;
        autoColumnIdsRef.current = new Set(inferColumns(state.data, options.getColumnHeader).map((column) => column.id));
    }, [options.columns, options.getColumnHeader, state.data]);

    // Reconcile plugins when the plugin list changes. Plugins removed from the
    // list are unregistered (their cleanup restores default behavior); new ones
    // are registered. Declared before the data sync so that, on a switch, the
    // old plugin is gone before data is replaced and the new one is attached
    // before the new data arrives. The first run is skipped: the Grid
    // constructor already registered the initial plugins.
    const pluginsSyncedRef = useRef(false);
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (!pluginsSyncedRef.current) {
            pluginsSyncedRef.current = true;
            return;
        }
        grid.setPlugins(options.plugins);
    }, [grid, options.plugins]);

    // Sync data when the data reference changes (async load, pagination,
    // parent-side filtering). Skip on the first run — the Grid constructor
    // already initialised data from options.data. Only sync on subsequent
    // reference changes.
    const dataSyncedRef = useRef(false);
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (!dataSyncedRef.current) {
            dataSyncedRef.current = true;
            return;
        }
        grid.setData(options.data ?? []);
    }, [grid, options.data]);

    // Sync columns when the columns reference changes (e.g. dynamic column
    // definitions). Skip on the first run — plugins may have prepended
    // selection/sorting columns during registerPlugin() in the Grid
    // constructor, and calling grid.setColumns here would overwrite those
    // injected columns. Only sync on subsequent changes to options.columns.
    //
    // StrictMode note: `options.columns` is a new array reference on every
    // render, but its entries are usually the same column objects (a new
    // array wrapping the same definitions). We compare by reference of the
    // *entries*, not the array itself, so a re-render under StrictMode does
    // not wipe plugin-injected columns (selection/sorting). The reference
    // comparison also avoids redundant setColumns calls that would clobber
    // plugin state when nothing actually changed.
    const columnsSyncedRef = useRef(false);
    const lastSyncedColumnsRef = useRef<GridOptions<T>["columns"]>(undefined);
    const lastSyncedDefaultColumnDefRef = useRef<GridOptions<T>["defaultColumnDef"]>(undefined);
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (!columnsSyncedRef.current) {
            columnsSyncedRef.current = true;
            lastSyncedColumnsRef.current = options.columns;
            lastSyncedDefaultColumnDefRef.current = options.defaultColumnDef;
            return;
        }
        const prev = lastSyncedColumnsRef.current ?? [];
        const next = options.columns ?? [];
        const columnsChanged: boolean = prev.length !== next.length || prev.some((column, index) => column !== next[index]);
        const defaultColumnDefChanged: boolean = lastSyncedDefaultColumnDefRef.current !== options.defaultColumnDef;
        if (columnsChanged || defaultColumnDefChanged) {
            const previousColumnsWereAuto: boolean = lastSyncedColumnsRef.current === undefined;
            lastSyncedColumnsRef.current = options.columns;
            lastSyncedDefaultColumnDefRef.current = options.defaultColumnDef;
            // Merge the user's column definitions into the current (plugin-enriched)
            // columns instead of replacing them wholesale. Plugins such as the resize
            // plugin inject properties (e.g. `headerRenderer`) into columns that are
            // not part of the user's column definitions; replacing columns with the
            // raw definitions would strip them and break e.g. column resize handles.
            const current = grid.getState().columns;
            const autoColumnIds: Set<string> =
                previousColumnsWereAuto && options.columns !== undefined
                    ? autoColumnIdsRef.current.size > 0
                        ? autoColumnIdsRef.current
                        : new Set(
                              inferColumns(grid.getState().data, options.getColumnHeader).map((column) => column.id),
                          )
                    : new Set();
            // Merge the user's column definitions INTO the current (plugin-enriched)
            // columns instead of replacing them wholesale. Iterating over `current`
            // preserves plugin-injected columns (e.g. the selection column prepended
            // by SelectionPlugin) that have no corresponding entry in `options.columns`.
            // Columns are matched by `id` (not by index) because plugin columns may be
            // prepended/appended and shift positions. User column properties are merged
            // on top; plugin-owned metadata that the user did not override is kept.
            // User columns with no match in `current` are appended at the end.
            const currentById = new Map<string, CoreColumnDef<T>>();
            current.forEach((column) => currentById.set(column.id, column));
            const merged: CoreColumnDef<T>[] = [];
            current.forEach((currentColumn) => {
                const userColumn = next.find((c) => c.id === currentColumn.id);
                if (!userColumn) {
                    if (!autoColumnIds.has(currentColumn.id)) merged.push(currentColumn);
                    return;
                }
                const enriched: CoreColumnDef<T> = { ...userColumn };
                if (userColumn.headerRenderer === undefined && currentColumn.headerRenderer !== undefined) {
                    enriched.headerRenderer = currentColumn.headerRenderer;
                }
                if (!isColumnGroup(enriched) && !isColumnGroup(currentColumn) && !isColumnGroup(userColumn)) {
                    const leaf = enriched as ColumnLeafDef<T>;
                    const currentLeaf = currentColumn as ColumnLeafDef<T>;
                    const userLeaf = userColumn as ColumnLeafDef<T>;
                    if (userLeaf.sortable === undefined) leaf.sortable = currentLeaf.sortable;
                    if (userLeaf.sortState === undefined) leaf.sortState = currentLeaf.sortState;
                    if (userLeaf.sortIndex === undefined) leaf.sortIndex = currentLeaf.sortIndex;
                }
                merged.push(enriched);
            });
            next.forEach((userColumn) => {
                if (!currentById.has(userColumn.id)) merged.push(userColumn);
            });
            grid.setColumns(merged, options.defaultColumnDef);
        }
    }, [grid, options.columns, options.defaultColumnDef]);

    // Controlled filter model: applied when the host passes a new reference.
    // Skipped on the first run — the Grid constructor already applied it.
    const filterSyncedRef = useRef(false);
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (!filterSyncedRef.current) {
            filterSyncedRef.current = true;
            return;
        }
        if (options.filterModel) grid.setFilterModel(options.filterModel);
    }, [grid, options.filterModel]);

    // Sync the base row height when the prop changes (e.g. a theme scaling the
    // whole grid). The Grid constructor already applied the initial value, so
    // the first run is skipped. Without this the virtualizer geometry would stay
    // at the construction-time height and the scroll math would drift.
    // Sync the base row height when the prop changes. The Grid constructor
    // already applied the initial value, so the first run is skipped.
    const rowHeightSyncedRef = useRef<number | undefined>(options.rowHeight);
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (options.rowHeight === rowHeightSyncedRef.current) return;
        rowHeightSyncedRef.current = options.rowHeight;
        grid.setMetrics({ rowHeight: options.rowHeight });
    }, [grid, options.rowHeight]);

    const headerRowHeightSyncedRef = useRef<number | undefined>(options.headerRowHeight);
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (options.headerRowHeight === headerRowHeightSyncedRef.current) return;
        headerRowHeightSyncedRef.current = options.headerRowHeight;
        grid.setMetrics({ headerRowHeight: options.headerRowHeight ?? null });
    }, [grid, options.headerRowHeight]);

    // Sync the theme scale when the prop changes. Core derives rowHeight from
    // scale (baseRowHeight × scale) and updates the virtualizer geometry, so
    // scroll math stays in sync. Each grid instance owns its own scale — this
    // does NOT leak into other grids on the page.
    const scaleSyncedRef = useRef<number | undefined>(options.scale);
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (options.scale === scaleSyncedRef.current) return;
        scaleSyncedRef.current = options.scale;
        grid.setMetrics({ scale: options.scale });
    }, [grid, options.scale]);

    // Sync loading state. An explicit boolean prop always wins and is applied
    // on every change (including the first flush — the Grid constructor may
    // have been created with a stale value). `undefined` means the host does
    // not manage loading: the core or a plugin (e.g. InfiniteScrollPlugin
    // during its initial fetch in register()) may own the state, and the prop
    // must not stomp it with a forced `false`.
    useEffect(() => {
        if (grid.isDestroyed()) return;
        if (options.loading === undefined) return;
        grid.setLoading(!!options.loading);
    }, [grid, options.loading]);

    const editableSyncedRef = useRef(options.editable);
    useEffect(() => {
        if (grid.isDestroyed() || options.editable === editableSyncedRef.current) return;
        editableSyncedRef.current = options.editable;
        grid.setEditable(options.editable);
    }, [grid, options.editable]);

    return {
        grid,
        state,
        viewportData: grid.getViewportData(),
    };
}
