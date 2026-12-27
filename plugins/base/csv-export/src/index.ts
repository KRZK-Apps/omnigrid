import {
    flattenColumns,
    type ColumnLeafDef,
    type GridAction,
    type GridApi,
    type GridPlugin,
    type SlotMount,
    type SlotRenderContext,
    type UIButtonControl,
} from "@omnigrid/core";

import { serializeCsv, validateCsvDelimiter } from "./csv.js";
import type {
    ExportButtonOptions,
    ExportButtonRenderContext,
    ExportData,
    ExportFormat,
    ExportPluginOptions,
    ExportScope,
} from "./types.js";

export { serializeCsv } from "./csv.js";
export type {
    ExportButtonOptions,
    ExportButtonRenderContext,
    ExportData,
    ExportFormat,
    ExportPluginOptions,
    ExportScope,
} from "./types.js";

interface RegisteredFormat<T> {
    format: ExportFormat<T>;
    unregisterActions: Array<() => void>;
    unmountButtons: Array<() => void>;
}

/** Adds CSV export functionality and optionally mounts configured export buttons. */
export class ExportPlugin<T> implements GridPlugin<T> {
    /** Stable plugin name used for registration and diagnostics. */
    public readonly name: string = "@omnigrid/csv-export-plugin";

    private readonly options: Required<Omit<ExportPluginOptions<T>, "buttons">> & Pick<ExportPluginOptions<T>, "buttons">;
    private readonly formats: Map<string, RegisteredFormat<T>> = new Map();
    private api?: GridApi<T>;
    private unregisterMethods?: () => void;

    /** Creates the exporter; no UI is mounted unless button placements are configured. */
    public constructor(options: ExportPluginOptions<T> = {}) {
        this.options = {
            buttons: options.buttons,
            filename: options.filename ?? "grid",
            delimiter: options.delimiter ?? ",",
            suppressQuotes: options.suppressQuotes ?? false,
            includeBom: options.includeBom ?? true,
            escapeFormulaInjection: options.escapeFormulaInjection ?? true,
        };
        validateCsvDelimiter(this.options.delimiter);
        if (this.options.filename.trim().length === 0) {
            throw new Error("Export filename cannot be empty");
        }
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
            getExportFormats: () => this.getExportFormats(),
            registerExportFormat: (format: ExportFormat<T>) => this.registerFormat(format),
            downloadExport: (formatId: string, scope?: ExportScope) => this.downloadExport(formatId, scope),
            serializeCsv: (scope?: ExportScope) => this.serializeCsv(scope),
        });
        this.registerFormat({
            id: "csv",
            label: "CSV",
            extension: "csv",
            mimeType: "text/csv;charset=utf-8",
            serialize: (data: ExportData<T>) => serializeCsv(data, this.options),
        });

        return (): void => {
            for (const registered of Array.from(this.formats.values())) {
                registered.unmountButtons.forEach((unmount: () => void) => unmount());
                registered.unregisterActions.forEach((unregister: () => void) => unregister());
            }
            this.formats.clear();
            this.unregisterMethods?.();
            this.unregisterMethods = undefined;
            this.api = undefined;
        };
    }

    /**
     * Returns export formats registered on this plugin.
     * @returns Registered formats in insertion order.
     * @api
     */
    public getExportFormats(): ExportFormat<T>[] {
        return Array.from(this.formats.values(), (registered: RegisteredFormat<T>) => registered.format);
    }

    /**
     * Serializes all grid rows or selected rows to CSV text.
     * @param scope - Row scope to serialize.
     * @returns CSV text including the configured BOM behavior.
     * @api
     */
    public serializeCsv(scope: ExportScope = "all"): string {
        const format: ExportFormat<T> | undefined = this.formats.get("csv")?.format;
        if (!format) throw new Error("CSV export format is not registered");
        const serialized: BlobPart = format.serialize(this.getExportData(scope));
        if (typeof serialized !== "string") {
            throw new Error("The CSV export format must serialize to text");
        }
        return serialized;
    }

    /**
     * Serializes and downloads a registered export format.
     * @param formatId - Registered format ID.
     * @param scope - Row scope to export.
     * @api
     */
    public downloadExport(formatId: string, scope: ExportScope = "all"): void {
        this.getApi();
        const format: ExportFormat<T> | undefined = this.formats.get(formatId)?.format;
        if (!format) throw new Error(`Unknown export format: ${formatId}`);
        if (
            typeof document === "undefined" ||
            typeof Blob === "undefined" ||
            typeof URL.createObjectURL !== "function" ||
            !document.body
        ) {
            throw new Error("Downloading grid exports requires a browser environment");
        }
        const content: BlobPart = format.serialize(this.getExportData(scope));
        const blob: Blob = new Blob([content], { type: format.mimeType });
        const url: string = URL.createObjectURL(blob);
        const anchor: HTMLAnchorElement = document.createElement("a");
        anchor.href = url;
        anchor.download = this.getFilename(format, scope);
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

    private registerFormat(format: ExportFormat<T>): () => void {
        const api: GridApi<T> = this.getApi();
        if (!format.id.trim() || !format.label.trim() || !/^[a-z0-9]+$/i.test(format.extension)) {
            throw new Error("Export format requires an ID, label, and alphanumeric file extension");
        }
        if (this.formats.has(format.id)) {
            throw new Error(`Export format is already registered: ${format.id}`);
        }
        const actions: GridAction<T>[] = [
            this.createAction(format, "all"),
            this.createAction(format, "selected"),
        ];
        const registered: RegisteredFormat<T> = {
            format,
            unregisterActions: actions.map((action: GridAction<T>) => api.actions.register(action)),
            unmountButtons: [],
        };
        this.formats.set(format.id, registered);
        registered.unmountButtons = this.mountButtons(format);

        return (): void => {
            if (this.formats.get(format.id) !== registered) return;
            registered.unmountButtons.forEach((unmount: () => void) => unmount());
            registered.unregisterActions.forEach((unregister: () => void) => unregister());
            this.formats.delete(format.id);
        };
    }

    private mountButtons(format: ExportFormat<T>): Array<() => void> {
        const api: GridApi<T> = this.getApi();
        const unmounts: Array<() => void> = [];

        for (const scope of ["all", "selected"] as ExportScope[]) {
            const buttonOptions: ExportButtonOptions<T> | undefined = this.options.buttons?.[scope];
            if (!buttonOptions) continue;

            const mount: SlotMount<T> = api.slots.mount(
                buttonOptions.slot,
                (context: SlotRenderContext<T>) => this.renderButton(format, scope, buttonOptions, context),
                {
                    id: `omnigrid-export-${format.id}-${scope}`,
                    priority: buttonOptions.priority ?? 0,
                    position: buttonOptions.position ?? "end",
                },
            );
            unmounts.push(() => mount.unmount());
        }

        return unmounts;
    }

    private renderButton(
        format: ExportFormat<T>,
        scope: ExportScope,
        options: ExportButtonOptions<T>,
        context: SlotRenderContext<T>,
    ): unknown {
        const label: string = this.getActionLabel(format, scope);
        const disabled: boolean = scope === "selected" && (context.api.getRowSelection()?.getSelectedRowIds().length ?? 0) === 0;
        const onExport: () => void = () => this.downloadExport(format.id, scope);
        const renderContext: ExportButtonRenderContext<T> = {
            api: context.api,
            format,
            scope,
            disabled,
            onExport,
        };

        if (options.renderButton) return options.renderButton(renderContext);

        const button: UIButtonControl = {
            id: `omnigrid-export-${format.id}-${scope}`,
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

    private createAction(format: ExportFormat<T>, scope: ExportScope): GridAction<T> {
        return {
            id: `omnigrid-export-${format.id}-${scope}`,
            label: this.getActionLabel(format, scope),
            icon: "export",
            surfaces: ["toolbar", "contextMenu"],
            group: "export",
            isEnabled:
                scope === "selected"
                    ? () => (this.getApi().getRowSelection()?.getSelectedRowIds().length ?? 0) > 0
                    : undefined,
            run: () => this.downloadExport(format.id, scope),
        };
    }

    private getExportData(scope: ExportScope): ExportData<T> {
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
        return { scope, rows, columns };
    }

    private getSelectedRowIds(api: GridApi<T>): Set<string | number> {
        return new Set(api.getRowSelection()?.getSelectedRowIds() ?? []);
    }

    private getActionLabel(format: ExportFormat<T>, scope: ExportScope): string {
        return scope === "selected" ? `Export selected rows to ${format.label}` : `Export all rows to ${format.label}`;
    }

    private getFilename(format: ExportFormat<T>, scope: ExportScope): string {
        const baseName: string = this.options.filename.replace(/\.[^.]+$/, "");
        const suffix: string = scope === "selected" ? "-selected" : "";
        return `${baseName}${suffix}.${format.extension}`;
    }

    private getApi(): GridApi<T> {
        if (!this.api || this.api.isDestroyed()) throw new Error("ExportPlugin is not registered on an active grid");
        return this.api;
    }
}
