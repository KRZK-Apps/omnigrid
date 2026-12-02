import type { ColumnDef, ColumnLeafDef, GridApi, GridPlugin, SortDirection } from "@omnigrid/core";
import { flattenColumns, isColumnGroup } from "@omnigrid/core";
import type { SortModelItem } from "./types.js";

export type { SortModelItem } from "./types.js";

/** Configuration for the sorting plugin. */
export interface SortingPluginOptions<T> {
    /** Compares two cell values; defaults to a type-aware comparator. */
    /** @default built-in type-aware comparator */
    compare?: (left: unknown, right: unknown, column: ColumnLeafDef<T>) => number;
    /** Runs sorting locally or leaves row ordering to the data source. @default "client" */
    mode?: "client" | "server";
    /** Called with a copy of the sort model whenever it changes. */
    onChange?: (sortModel: SortModelItem[]) => void;
    /** Enables the `asc -> desc -> none` header-click cycle. @default true */
    tristate?: boolean;
}

function defaultCompare(left: unknown, right: unknown): number {
    if (left == null && right == null) return 0;
    if (left == null) return -1;
    if (right == null) return 1;
    if (typeof left === "number" && typeof right === "number") return left - right;
    if (left instanceof Date && right instanceof Date) return left.getTime() - right.getTime();

    const lStr = String(left);
    const rStr = String(right);
    if (lStr === rStr) return 0;
    // Быстрое строковое сравнение вместо localeCompare — на 10-100x быстрее
    // при больших наборах данных. localeCompare оставлен для кастомных
    // компараторов через колонку comparator.
    return lStr < rStr ? -1 : 1;
}

/** Adds column-header sorting and programmatic sort controls to a grid. */
export class SortingPlugin<T> implements GridPlugin<T> {
    public readonly name = "@omnigrid/sorting-plugin";
    private api?: GridApi<T>;
    private sortModel: SortModelItem[] = [];
    private unregisterProcessor?: () => void;
    private unregisterHeaderClick?: () => void;
    private unregisterMethods?: () => void;
    private readonly compare: (left: unknown, right: unknown, column: ColumnLeafDef<T>) => number;
    private readonly mode: "client" | "server";
    private readonly onChange?: (sortModel: SortModelItem[]) => void;
    private tristate: boolean;

    public constructor(options: SortingPluginOptions<T> = {}) {
        this.compare = options.compare ?? ((left, right) => defaultCompare(left, right));
        this.mode = options.mode ?? "client";
        this.onChange = options.onChange;
        this.tristate = options.tristate ?? true;
    }

    public register(api: GridApi<T>): () => void {
        this.api = api;
        if (this.mode === "client") {
            this.unregisterProcessor = api.pipeline.registerProcessor({
                stage: "sort",
                priority: 0,
                process: (data) => this.sortData(data),
            });
        }
        this.unregisterHeaderClick = api.on("headerClick", ({ columnId, multiSort }) => {
            this.toggle(columnId, multiSort);
        });
        this.unregisterMethods = api.registerMethods({
            setSortModel: (model: SortModelItem[]) => this.setSortModel(model),
            getSortModel: () => this.getSortModel(),
        });
        this.initializeSortModel();

        return () => {
            this.unregisterProcessor?.();
            this.unregisterHeaderClick?.();
            this.unregisterMethods?.();
            this.unregisterProcessor = undefined;
            this.unregisterHeaderClick = undefined;
            this.unregisterMethods = undefined;
            this.sortModel = [];
            if (this.api && !this.api.isDestroyed()) {
                this.api.setState((prev) => ({ ...prev, sortModel: [] }));
            }
            this.stripColumnMetadata();
            this.api = undefined;
        };
    }

    private initializeSortModel(): void {
        if (!this.api) return;
        // Sorting applies to leaf columns only — group definitions carry none
        // of the sort metadata (sortable / sortState).
        const columns = flattenColumns(this.api.getState().columns);
        const initialSort = columns.filter((column) => column.sortState !== undefined).map((column) => ({ columnId: column.id, direction: column.sortState! }));
        if (initialSort.length > 0) {
            this.setSortModel(initialSort);
        } else {
            // Ensure sortable columns advertise themselves from the start so the
            // header cursor (data-sortable) is correct before any header click.
            this.updateColumnMetadata();
        }
    }

    /**
     * Returns the current sort descriptors in priority order.
     * @api
     */
    public getSortModel(): SortModelItem[] {
        return this.sortModel.map((item) => ({ ...item }));
    }

    /**
     * Sets the sort model. Passing an empty array clears all sorting.
     * @api
     */
    public setSortModel(sortModel: SortModelItem[]): void {
        performance.mark("omnigrid.sort.setSortModel.start");
        this.sortModel = sortModel.map((item) => ({ ...item }));
        this.updateColumnMetadata();
        const model: SortModelItem[] = this.getSortModel();
        this.api?.setState((prev) => ({ ...prev, sortModel: model }));
        this.api?.emit("sortingChanged", model);
        this.onChange?.(model);
        performance.mark("omnigrid.sort.setSortModel.end");
        performance.measure("OmniGrid Sort setSortModel", "omnigrid.sort.setSortModel.start", "omnigrid.sort.setSortModel.end");
    }

    /**
     * Removes all sort descriptors and restores the original row order.
     * @api
     */
    public clearSort(): void {
        this.setSortModel([]);
    }

    /**
     * Updates whether header clicks can clear the active sort.
     * @api
     */
    public setTristate(tristate: boolean): void {
        this.tristate = tristate;
    }

    private toggle(columnId: string, multiSort: boolean): void {
        const column = flattenColumns(this.api?.getState().columns ?? []).find((item) => item.id === columnId);
        if (!column || column.sortable === false) return;

        const currentIndex = this.sortModel.findIndex((item) => item.columnId === columnId);
        const current = currentIndex >= 0 ? this.sortModel[currentIndex].direction : undefined;
        const next: SortDirection | undefined = current === undefined ? "asc" : current === "asc" ? "desc" : this.tristate ? undefined : "asc";
        const nextModel = multiSort ? [...this.sortModel] : [];

        if (currentIndex >= 0) nextModel.splice(multiSort ? currentIndex : 0, 1);
        if (next) nextModel.push({ columnId, direction: next });
        this.setSortModel(nextModel);
    }

    private sortData(data: T[]): T[] {
        if (this.sortModel.length === 0 || !this.api) return data;
        const columns = flattenColumns(this.api.getState().columns);

        // Предварительно вычисляем ключи сортировки для каждой строки — один
        // проход O(n) вместо O(n log n) вызовов getValue внутри компаратора.
        const sortKeys: { column: ColumnLeafDef<T>; compare: (left: unknown, right: unknown, column: ColumnLeafDef<T>) => number; direction: SortDirection }[] = [];
        for (const sort of this.sortModel) {
            const column = columns.find((item) => item.id === sort.columnId);
            if (!column) continue;
            const compare = column.comparator ?? this.compare;
            sortKeys.push({ column, compare, direction: sort.direction as SortDirection });
        }

        if (sortKeys.length === 0) return data;

        return data
            .map((value, index) => ({
                value,
                index,
                keys: sortKeys.map(sk => this.getValue(value, sk.column)),
            }))
            .sort((left, right) => {
                for (let i = 0; i < sortKeys.length; i++) {
                    const { compare, direction } = sortKeys[i];
                    const result = compare(left.keys[i], right.keys[i], sortKeys[i].column);
                    if (result !== 0) return direction === "asc" ? result : -result;
                }
                return left.index - right.index;
            })
            .map(({ value }) => value);
    }

    private getValue(row: T, column: ColumnLeafDef<T>): unknown {
        if (column.valueGetter) return column.valueGetter(row);
        // `field` is `keyof T | string` (loose rows), so index via a string-keyed cast.
        if (column.field) return (row as Record<string, unknown>)[column.field as string];
        return undefined;
    }

    /** Removes sort metadata from the columns so the grid returns to its unsorted default. */
    private stripColumnMetadata(): void {
        const api: GridApi<T> | undefined = this.api;
        if (!api || api.isDestroyed()) return;
        const strip = (columns: ColumnDef<T>[]): ColumnDef<T>[] =>
            columns.map((column) => {
                if (isColumnGroup(column)) return { ...column, children: strip(column.children) };
                return {
                    ...column,
                    sortable: column.sortable === false ? false : undefined,
                    sortState: undefined,
                    sortIndex: undefined,
                };
            });
        api.setColumns(strip(api.getState().columns));
    }

    private updateColumnMetadata(): void {
        if (!this.api) return;
        const model = new Map(this.sortModel.map((item) => [item.columnId, item.direction]));
        const sortIndices = this.sortModel.length > 1
            ? new Map(this.sortModel.map((item, index) => [item.columnId, index + 1]))
            : new Map<string, number>();
        // Rebuild the hierarchy: leaf definitions at any nesting depth get the
        // updated sort metadata; group definitions pass through with their
        // children recursively updated.
        const updateColumns = (columns: ColumnDef<T>[]): ColumnDef<T>[] =>
            columns.map((column) => {
                if (isColumnGroup(column)) {
                    return { ...column, children: updateColumns(column.children) };
                }
                return {
                    ...column,
                    sortable: column.sortable === false ? false : true,
                    sortState: model.get(column.id),
                    sortIndex: sortIndices.get(column.id),
                };
            });
        this.api.setColumns(updateColumns(this.api.getState().columns));
    }
}
