import {
    flattenColumns,
    type ColumnLeafDef,
    type GridAction,
    type GridApi,
    type GridPlugin,
    type SlotContent,
    type SlotMount,
    type SlotRenderContext,
    type UIButtonControl,
} from "@omnigrid/core";

import { serializeCsv, validateCsvDelimiter } from "./csv.js";
import type {
    CsvExportButtonOptions,
    CsvExportButtonRenderContext,
    CsvExportData,
    CsvExportPluginOptions,
    CsvExportScope,
} from "./types.js";

export { serializeCsv } from "./csv.js";
export type {
    CsvExportButtonOptions,
    CsvExportButtonRenderContext,
    CsvExportData,
    CsvExportPluginOptions,
    CsvExportScope,
} from "./types.js";

const PLUGIN_NAME: string = "@omnigrid/csv-export-plugin";
const CSV_MIME_TYPE: string = "text/csv;charset=utf-8";

/**
 * Adds CSV serialization and downloads, with optional buttons for each row scope.
 *
 * @api
 */
export class CsvExportPlugin<T> implements GridPlugin<T> {
    /** @api Unique, namespaced plugin identifier. */
    public readonly name: string = PLUGIN_NAME;

    private readonly options: Required<Omit<CsvExportPluginOptions<T>, "buttons">> &
        Pick<CsvExportPluginOptions<T>, "buttons">;
    private api: GridApi<T> | null = null;
    private unregisterMethods: (() => void) | null = null;
    private readonly unregisterActions: Array<() => void> = [];
    private readonly unmountButtons: Array<() => void> = [];

    /** Creates the CSV exporter; no UI is mounted unless button placements are configured. */
    public constructor(options: CsvExportPluginOptions<T> = {}) {
        const filename: string = options.filename ?? "grid";
        const delimiter: string = options.delimiter ?? ",";
        validateCsvDelimiter(delimiter);
        if (filename.trim().length === 0) {
            throw new Error("CSV export filename cannot be empty.");
        }

        this.options = {
            buttons: options.buttons,
            filename,
            delimiter,
            suppressQuotes: options.suppressQuotes ?? false,
            includeBom: options.includeBom ?? true,
            escapeFormulaInjection: options.escapeFormulaInjection ?? true,
        };
    }

    /**
     * Registers CSV export methods and actions, plus only the configured slot buttons.
     * @param api - Grid instance that owns the exporter.
     * @returns Cleanup callback to unregister plugin contributions.
     * @api
     */
    public register(api: GridApi<T>): () => void {
        this.api = api;
        this.unregisterMethods = api.registerMethods({
            serializeCsv: (scope?: CsvExportScope) => this.serializeCsv(scope),
            downloadCsv: (scope?: CsvExportScope) => this.downloadCsv(scope),
        });
        for (const scope of ["all", "selected"] as CsvExportScope[]) {
            this.registerScope(scope);
        }

        return (): void => this.teardown();
    }

    /**
     * Serializes all grid rows or selected rows to CSV text.
     * @param scope - Row scope to serialize.
     * @returns CSV text including the configured BOM behavior.
     * @api
     */
    public serializeCsv(scope: CsvExportScope = "all"): string {
        return serializeCsv(this.getExportData(scope), this.options);
    }

    /**
     * Serializes and downloads a CSV file.
     * @param scope - Row scope to export.
     * @api
     */
    public downloadCsv(scope: CsvExportScope = "all"): void {
        this.getApi();
        if (
            typeof document === "undefined" ||
            typeof window === "undefined" ||
            typeof Blob === "undefined" ||
            typeof URL.createObjectURL !== "function" ||
            !document.body
        ) {
            throw new Error("Downloading CSV exports requires a browser environment.");
        }

        const content: string = this.serializeCsv(scope);
        const blob: Blob = new Blob([content], { type: CSV_MIME_TYPE });
        const url: string = URL.createObjectURL(blob);
        const anchor: HTMLAnchorElement = document.createElement("a");
        anchor.href = url;
        anchor.download = this.getFilename(scope);
        anchor.style.display = "none";
        document.body.appendChild(anchor);
        try {
            anchor.click();
        } finally {
            anchor.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 0);
        }
    }

    /**
     * Changes the CSV field delimiter used for subsequent serialization and downloads.
     * @param delimiter - One character other than a quote or line break.
     * @api
     */
    public setDelimiter(delimiter: string): void {
        validateCsvDelimiter(delimiter);
        this.options.delimiter = delimiter;
    }

    private registerScope(scope: CsvExportScope): void {
        const api: GridApi<T> = this.getApi();
        const action: GridAction<T> = this.createAction(scope);
        this.unregisterActions.push(api.actions.register(action));

        const buttonOptions: CsvExportButtonOptions<T> | undefined = this.options.buttons?.[scope];
        if (!buttonOptions) return;
        const mount: SlotMount<T> = api.slots.mount(
            buttonOptions.slot,
            (context: SlotRenderContext<T>) => this.renderButton(scope, buttonOptions, context),
            {
                id: action.id,
                priority: buttonOptions.priority ?? 0,
                position: buttonOptions.position ?? "end",
            },
        );
        this.unmountButtons.push(() => mount.unmount());
    }

    private createAction(scope: CsvExportScope): GridAction<T> {
        const label: string = this.getActionLabel(scope);
        return {
            id: `omnigrid-export-csv-${scope}`,
            label,
            icon: "export",
            surfaces: ["toolbar", "contextMenu"],
            group: "export",
            isEnabled:
                scope === "selected"
                    ? () => (this.getApi().getRowSelection()?.getSelectedRowIds().length ?? 0) > 0
                    : undefined,
            run: () => this.downloadCsv(scope),
        };
    }

    private renderButton(
        scope: CsvExportScope,
        options: CsvExportButtonOptions<T>,
        context: SlotRenderContext<T>,
    ): SlotContent {
        const label: string = this.getActionLabel(scope);
        const disabled: boolean = scope === "selected" && (context.api.getRowSelection()?.getSelectedRowIds().length ?? 0) === 0;
        const onExport: () => void = () => this.downloadCsv(scope);
        const renderContext: CsvExportButtonRenderContext<T> = {
            api: context.api,
            scope,
            disabled,
            onExport,
        };
        if (options.renderButton) return options.renderButton(renderContext);

        const button: UIButtonControl = {
            id: `omnigrid-export-csv-${scope}`,
            type: "button",
            text: options.text,
            tooltip: options.tooltip ?? (options.text ? undefined : label),
            ariaLabel: options.ariaLabel ?? label,
            icon: options.icon === null ? undefined : (options.icon ?? "export"),
            variant: options.variant ?? "secondary",
            className: ["omnigrid-export-button", options.className].filter(Boolean).join(" "),
            width: options.width ?? "auto",
            disabled,
            onClick: onExport,
        };
        return button;
    }

    private getExportData(scope: CsvExportScope): CsvExportData<T> {
        const api: GridApi<T> = this.getApi();
        const selectedRowIds: Set<string | number> = scope === "selected" ? this.getSelectedRowIds(api) : new Set();
        const rows: T[] =
            scope === "all"
                ? api.getProcessedData({ excludeStages: ["paginate"] })
                : api.getState().data.filter((row: T, index: number) => selectedRowIds.has(api.getRowId(row, index)));
        const columns: ColumnLeafDef<T>[] = flattenColumns(api.getState().columns).filter(
            (column: ColumnLeafDef<T>) =>
                column.hidden !== true && (column.field !== undefined || column.valueGetter !== undefined),
        );
        return { rows, columns };
    }

    private getSelectedRowIds(api: GridApi<T>): Set<string | number> {
        return new Set(api.getRowSelection()?.getSelectedRowIds() ?? []);
    }

    private getActionLabel(scope: CsvExportScope): string {
        return scope === "selected" ? "Export selected rows to CSV" : "Export all rows to CSV";
    }

    private getFilename(scope: CsvExportScope): string {
        const baseName: string = this.options.filename.replace(/\.[^.]+$/, "");
        const suffix: string = scope === "selected" ? "-selected" : "";
        return `${baseName}${suffix}.csv`;
    }

    private teardown(): void {
        this.unmountButtons.forEach((unmount: () => void) => unmount());
        this.unmountButtons.length = 0;
        this.unregisterActions.forEach((unregister: () => void) => unregister());
        this.unregisterActions.length = 0;
        this.unregisterMethods?.();
        this.unregisterMethods = null;
        this.api = null;
    }

    private getApi(): GridApi<T> {
        if (!this.api || this.api.isDestroyed()) throw new Error("CsvExportPlugin is not registered on an active grid.");
        return this.api;
    }
}
