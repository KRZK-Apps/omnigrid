import type {
    ColumnDef,
    GridApi,
    GridPlugin,
    SlotMount,
    SlotRenderContext,
    UIControlDescriptor,
    UISelectOption,
} from "@omnigrid/core";
import type {
    PaginationBlockConfig,
    PaginationBlockName,
    PaginationBlockOption,
    PaginationIconName,
    PaginationLabels,
    PaginationPluginOptions,
    PaginationSlotName,
    PaginationState,
} from "./types.js";

export type {
    PaginationBlockConfig,
    PaginationBlockName,
    PaginationBlockOption,
    PaginationIconName,
    PaginationLabels,
    PaginationPluginOptions,
    PaginationSlotName,
    PaginationState,
};

const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZES = [20, 50, 100];
const ALL_BLOCKS: PaginationBlockName[] = ["rowInfo", "pageSize", "navigation"];
const DEFAULT_BLOCKS: PaginationBlockName[] = ["navigation"];
const SLOT_ID = "@omnigrid/pagination";

const DEFAULT_LABELS: Required<PaginationLabels> = {
    firstAriaLabel: "First page",
    prevAriaLabel: "Previous page",
    nextAriaLabel: "Next page",
    lastAriaLabel: "Last page",
    pageSizeLabel: "Page Size:",
    pageSizesLabel: "Select rows per page",
    pageInfo: (page, totalPages) => `Page ${page} of ${totalPages}`,
    rowInfo: (from, to, totalRows) => `Rows ${from}–${to} of ${totalRows}`,
    pageCount: (totalPages) => `of ${totalPages}`,
};

const DEFAULT_ICONS: Record<PaginationIconName, string> = {
    first: "chevron-first",
    prev: "chevron-left",
    next: "chevron-right",
    last: "chevron-last",
};

function clampPage(page: number, totalPages: number): number {
    return Math.min(Math.max(1, page), Math.max(1, totalPages));
}

function getGroupHeaderRowCount<T>(columns: ColumnDef<T>[]): number {
    let deepestGroup = -1;

    const visit = (definitions: ColumnDef<T>[], depth: number): boolean => {
        let hasVisibleLeaf = false;
        for (const definition of definitions) {
            if ("children" in definition) {
                if (visit(definition.children, depth + 1)) {
                    deepestGroup = Math.max(deepestGroup, depth);
                    hasVisibleLeaf = true;
                }
            } else if (!definition.hidden) {
                hasVisibleLeaf = true;
            }
        }
        return hasVisibleLeaf;
    };

    visit(columns, 0);
    return deepestGroup + 1;
}

/**
 * Adds client- or server-side pagination and navigation controls to a grid.
 */
export class PaginationPlugin<T> implements GridPlugin<T> {
    public readonly name = "@omnigrid/pagination-plugin";
    private api: GridApi<T> | undefined;
    private page: number;
    private pageSize: number;
    private readonly pageSizes: number[];
    private readonly autoPageSizeEnabled: boolean;
    private totalRows = 0;
    private pageSizesOpen = false;
    private pageInputValue: string | undefined;
    private unregisterProcessor: (() => void) | undefined;
    private slotMounts: SlotMount<T>[] = [];
    private labels: Required<PaginationLabels>;
    private readonly icons: PaginationPluginOptions<T>["icons"];
    private readonly blockConfigs: PaginationBlockConfig[];
    private readonly quickJump: boolean;
    private readonly pageInputCharacters: number;
    private readonly mode: "client" | "server";
    private readonly onChange: PaginationPluginOptions<T>["onChange"];
    private unsubscribeStore: (() => void) | undefined;
    private unregisterMethods: (() => void) | undefined;
    private lastAutoPageSize: number | undefined;

    public constructor(options: PaginationPluginOptions<T> = {}) {
        this.pageSizes = [...(options.pageSizes ?? DEFAULT_PAGE_SIZES)];
        if (this.pageSizes.length === 0 || this.pageSizes.some((size) => !Number.isInteger(size) || size <= 0)) {
            throw new Error("Pagination pageSizes must contain positive integers");
        }
        if (new Set(this.pageSizes).size !== this.pageSizes.length) {
            throw new Error("Pagination pageSizes must not contain duplicates");
        }
        this.pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
        if (!Number.isInteger(this.pageSize) || this.pageSize < 0) {
            throw new Error("Pagination pageSize must be a non-negative integer");
        }
        this.autoPageSizeEnabled = this.pageSize === 0;
        if (this.pageSize > 0 && !this.pageSizes.includes(this.pageSize)) {
            this.pageSizes.push(this.pageSize);
            this.pageSizes.sort((left, right) => left - right);
        }
        this.mode = options.mode ?? "client";
        this.onChange = options.onChange;
        if (this.mode === "server" && !this.onChange) {
            throw new Error("Pagination server mode requires an onChange callback");
        }
        if (options.totalRows !== undefined && (!Number.isInteger(options.totalRows) || options.totalRows < 0)) {
            throw new Error("Pagination totalRows must be a non-negative integer");
        }
        this.totalRows = options.totalRows ?? 0;
        this.page = Math.max(1, options.initialPage ?? 1);
        this.labels = {
            ...DEFAULT_LABELS,
            ...(options.labels ?? {}),
            pageInfo: options.labels?.pageInfo ?? DEFAULT_LABELS.pageInfo,
            pageCount: options.labels?.pageCount ?? DEFAULT_LABELS.pageCount,
        };
        this.icons = options.icons;
        this.quickJump = options.quickJump ?? false;
        this.pageInputCharacters = options.pageInputCharacters ?? 2;
        if (!Number.isInteger(this.pageInputCharacters) || this.pageInputCharacters < 1) {
            throw new Error("Pagination pageInputCharacters must be a positive integer");
        }

        const rawBlocks = options.blocks ?? DEFAULT_BLOCKS;
        this.blockConfigs = rawBlocks.map((item) => {
            if (typeof item === "string") {
                return {
                    name: item,
                    slot: options.slot ?? "bottom",
                    position: options.position ?? "end",
                    priority: options.priority ?? 0,
                };
            }
            return {
                name: item.name,
                slot: item.slot ?? options.slot ?? "bottom",
                position: item.position ?? options.position ?? "end",
                priority: item.priority ?? options.priority ?? 0,
            };
        });

        const blockNames = this.blockConfigs.map((config) => config.name);
        if (new Set(blockNames).size !== blockNames.length || blockNames.some((block) => !ALL_BLOCKS.includes(block))) {
            throw new Error("Pagination blocks must contain unique valid block names");
        }
        if (this.blockConfigs.some((config) => ["left", "right"].includes(config.slot ?? ""))) {
            throw new Error("Pagination blocks can only be placed in the top or bottom slot");
        }
    }

    public register(api: GridApi<T>): () => void {
        this.api = api;
        const unregisterIcons: Array<() => void> = [];
        for (const name of ["first", "prev", "next", "last"] as const) {
            const icon = this.icons?.[name];
            if (icon) unregisterIcons.push(api.icons.register(this.getCustomIconName(name), icon));
        }
        if (this.mode === "client") {
            this.unregisterProcessor = api.pipeline.registerProcessor({
                stage: "paginate",
                priority: 0,
                process: (data) => this.applyPagination(data),
            });
        }
        this.unregisterMethods = api.registerMethods({
            setPage: (page: number) => this.goToPage(page),
            setPageSize: (pageSize: number) => this.setPageSize(pageSize),
            getPaginationState: () => this.getState(),
        });
        api.setState((prev) => ({ ...prev, pagination: this.getState() }));
        this.lastAutoPageSize = this.pageSize === 0 ? this.getEffectivePageSize() : undefined;
        // Auto page size depends on the viewport height AND the header height
        // (which changes with column groups). A single synchronous Store
        // subscription covers both cases and — unlike `viewportChange` — never
        // runs on scroll-only frames, since those bypass the Store entirely.
        this.unsubscribeStore = api.subscribe(() => this.handleViewportChange());

        this.slotMounts = this.blockConfigs.map((config) => {
            const id = `${SLOT_ID}:${config.name}`;
            return api.slots.mount(
                config.slot ?? "bottom",
                (context: SlotRenderContext<T>) => this.renderBlock(config.name, context),
                {
                    id,
                    priority: config.priority ?? 0,
                    position: config.position ?? "end",
                },
            );
        });

        return () => {
            unregisterIcons.forEach((unregisterIcon) => unregisterIcon());
            this.unregisterProcessor?.();
            this.unregisterProcessor = undefined;
            this.unregisterMethods?.();
            this.unregisterMethods = undefined;
            this.unsubscribeStore?.();
            this.unsubscribeStore = undefined;
            this.slotMounts.forEach((mount) => mount.unmount());
            this.slotMounts = [];
            if (this.api && !this.api.isDestroyed()) {
                this.api.setState((prev) => {
                    const next = { ...prev };
                    delete next.pagination;
                    return next;
                });
            }
            this.api = undefined;
        };
    }

    /**
     * Returns the current page, page size, total rows, and computed total pages.
     * @api
     */
    public getState(): PaginationState {
        const totalPages = Math.max(1, Math.ceil(this.totalRows / this.getEffectivePageSize()));
        return {
            page: clampPage(this.page, totalPages),
            pageSize: this.pageSize,
            totalRows: this.totalRows,
            totalPages,
        };
    }

    /**
     * Navigates to a specific 1-based page number, clamped to the available page range.
     * In server mode, calls onChange when the requested page changes.
     * @api
     */
    public goToPage(page: number): void {
        const state = this.getState();
        const nextPage = clampPage(page, state.totalPages);
        const pageChanged = nextPage !== this.page;
        this.page = nextPage;
        this.pageInputValue = String(nextPage);
        if (pageChanged) {
            this.clearSelectionIfAvailable();
            this.refresh();
            this.requestPage();
        } else if (this.api && !this.api.isDestroyed()) {
            this.api.refresh();
        }
    }

    /**
     * Advances to the next page.
     * @api
     */
    public nextPage(): void {
        this.goToPage(this.page + 1);
    }

    /**
     * Returns to the previous page.
     * @api
     */
    public prevPage(): void {
        this.goToPage(this.page - 1);
    }

    /**
     * Sets the page size and returns to the first page. In server mode, calls onChange.
     * Use 0 only when the plugin was configured with pageSize: 0.
     * @api
     */
    public setPageSize(pageSize: number): void {
        if (pageSize === 0 && !this.autoPageSizeEnabled) {
            throw new Error("Automatic pagination requires pageSize: 0 in the plugin options");
        }
        if (pageSize !== 0 && !this.pageSizes.includes(pageSize)) {
            throw new Error(`Unsupported pagination page size: ${pageSize}`);
        }
        if (pageSize === this.pageSize) return;
        this.pageSize = pageSize;
        this.page = 1;
        this.pageSizesOpen = false;
        this.lastAutoPageSize = pageSize === 0 ? this.getEffectivePageSize() : undefined;
        this.clearSelectionIfAvailable();
        this.refresh();
        this.requestPage();
    }

    /**
     * Updates the total dataset size, primarily for server-side pagination.
     * @api
     */
    public setTotalRows(totalRows: number): void {
        if (!Number.isInteger(totalRows) || totalRows < 0) {
            throw new Error("Pagination totalRows must be a non-negative integer");
        }
        this.totalRows = totalRows;
        const totalPages = Math.max(1, Math.ceil(totalRows / this.getEffectivePageSize()));
        const nextPage = clampPage(this.page, totalPages);
        const pageChanged = nextPage !== this.page;
        this.page = nextPage;
        if (pageChanged) this.pageInputValue = String(nextPage);
        if (this.api && !this.api.isDestroyed()) this.api.refresh();
        if (pageChanged) this.requestPage();
    }

    private applyPagination(data: T[]): T[] {
        this.totalRows = data.length;
        const pageSize = this.getEffectivePageSize();
        const totalPages = Math.max(1, Math.ceil(data.length / pageSize));
        if (this.page > totalPages) {
            this.page = totalPages;
            this.pageInputValue = String(totalPages);
        }
        const start = (this.page - 1) * pageSize;
        return data.slice(start, start + pageSize);
    }

    private refresh(): void {
        if (!this.api || this.api.isDestroyed()) return;
        this.api.scrollTo({ scrollTop: 0 });
        this.api.setState((prev) => ({ ...prev, pagination: this.getState() }));
        if (this.mode === "client") {
            this.api.setData(this.api.getState().data);
        } else {
            this.api.refresh();
        }
    }

    /**
     * Clears the row selection when a SelectionPlugin is registered.
     * Navigation (page change / page size change) invalidates any
     * selection that referenced rows no longer present on the new page.
     */
    private clearSelectionIfAvailable(): void {
        if (!this.api || this.api.isDestroyed()) return;
        const clearSelection = this.api.methods.clearSelection as (() => void) | undefined;
        if (typeof clearSelection === "function") {
            clearSelection();
        }
    }

    private getEffectivePageSize(): number {
        if (this.pageSize !== 0 || !this.api) return this.pageSize || 1;
        const state = this.api.getState();
        const headerHeight = (getGroupHeaderRowCount(state.columns) + 1) * state.rowHeight;
        const rowsHeight = Math.max(0, state.viewport.height - headerHeight);
        return Math.max(1, Math.floor(rowsHeight / state.rowHeight));
    }

    private handleViewportChange(): void {
        if (this.pageSize !== 0) return;
        const pageSize = this.getEffectivePageSize();
        if (pageSize === this.lastAutoPageSize) return;
        this.lastAutoPageSize = pageSize;
        const totalPages = Math.max(1, Math.ceil(this.totalRows / pageSize));
        const nextPage = clampPage(this.page, totalPages);
        const pageChanged = nextPage !== this.page;
        this.page = nextPage;
        this.pageInputValue = String(nextPage);
        if (pageChanged) this.clearSelectionIfAvailable();
        this.refresh();
        if (this.mode === "server" || pageChanged) this.requestPage();
    }

    private requestPage(): void {
        if (this.mode === "server") {
            this.onChange?.({ page: this.page, pageSize: this.getEffectivePageSize() });
        }
    }

    private renderBlock(name: PaginationBlockName, _context: SlotRenderContext<T>): UIControlDescriptor {
        const state = this.getState();
        if (name === "rowInfo") {
            const pageSize = this.getEffectivePageSize();
            const from = state.totalRows === 0 ? 0 : (state.page - 1) * pageSize + 1;
            const to = Math.min(state.page * pageSize, state.totalRows);
            return {
                id: `${name}-info`,
                type: "label",
                text: this.labels.rowInfo(from, to, state.totalRows),
                className: "omnigrid-pagination-label",
            };
        }
        if (name === "pageSize") {
            const options: UISelectOption[] = [...(this.autoPageSizeEnabled ? [0] : []), ...this.pageSizes].map(
                (size) => ({
                    value: String(size),
                    label: size === 0 ? "Auto" : String(size),
                }),
            );
            return {
                id: "page-size-group",
                type: "group",
                children: [
                    {
                        id: "page-size-label",
                        type: "label",
                        text: this.labels.pageSizeLabel,
                        className: "omnigrid-pagination-label",
                    },
                    {
                        id: "page-size-select",
                        type: "select",
                        value: state.pageSize === 0 ? "0" : String(state.pageSize),
                        options,
                        onChange: (value: string) => {
                            const pageSize = Number(value);
                            if (Number.isInteger(pageSize) && pageSize >= 0) this.setPageSize(pageSize);
                        },
                        ariaLabel: this.labels.pageSizeLabel,
                    },
                ],
            };
        }
        const lastPage = state.totalPages;
        const navChildren: UIControlDescriptor[] = [
            {
                id: "page-first",
                type: "button",
                icon: this.getIconName("first"),
                variant: "ghost",
                width: "auto",
                disabled: state.page <= 1,
                ariaLabel: this.labels.firstAriaLabel,
                onClick: () => this.goToPage(1),
            },
            {
                id: "page-prev",
                type: "button",
                icon: this.getIconName("prev"),
                variant: "ghost",
                width: "auto",
                disabled: state.page <= 1,
                ariaLabel: this.labels.prevAriaLabel,
                onClick: () => this.prevPage(),
            },
        ];
        if (this.quickJump) {
            navChildren.push({
                id: "page-input-group",
                type: "group",
                children: [
                    {
                        id: "page-input",
                        type: "number",
                        value: String(this.pageInputValue ?? state.page),
                        placeholder: String(state.page),
                        min: 1,
                        max: state.totalPages,
                        width: `calc(${this.pageInputCharacters}ch + 52px)`,
                        onChange: (value: string) => {
                            this.pageInputValue = value;
                            if (this.api && !this.api.isDestroyed()) this.api.refresh();
                        },
                        onEnter: () => {
                            const value = this.pageInputValue?.trim();
                            if (!value) return;
                            const page = Number(value);
                            if (Number.isInteger(page)) this.goToPage(page);
                        },
                        ariaLabel: this.labels.pageInfo(state.page, state.totalPages).replace(/<[^>]*>/g, ""),
                    },
                    {
                        id: "page-count",
                        type: "label",
                        text: this.labels.pageCount(state.totalPages),
                        className: "omnigrid-pagination-label",
                    },
                ],
            });
        } else {
            navChildren.push({
                id: "page-info",
                type: "label",
                text: this.labels.pageInfo(state.page, state.totalPages),
                className: "omnigrid-pagination-label",
            });
        }
        navChildren.push(
            {
                id: "page-next",
                type: "button",
                icon: this.getIconName("next"),
                variant: "ghost",
                width: "auto",
                disabled: state.page >= state.totalPages,
                ariaLabel: this.labels.nextAriaLabel,
                onClick: () => this.nextPage(),
            },
            {
                id: "page-last",
                type: "button",
                icon: this.getIconName("last"),
                variant: "ghost",
                width: "auto",
                disabled: state.page >= lastPage,
                ariaLabel: this.labels.lastAriaLabel,
                onClick: () => this.goToPage(lastPage),
            },
        );
        return {
            id: "navigation-group",
            type: "group",
            direction: "row",
            gap: "var(--omnigrid-control-gap, 8px)",
            children: navChildren,
        };
    }

    private getIconName(name: PaginationIconName): string {
        return this.icons?.[name] ? this.getCustomIconName(name) : DEFAULT_ICONS[name];
    }

    private getCustomIconName(name: PaginationIconName): string {
        return `${SLOT_ID}:${name}`;
    }
}
