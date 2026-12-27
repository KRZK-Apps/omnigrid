import type {
    ColumnLeafDef,
    GridApi,
    SlotContent,
    SlotName,
    SlotPosition,
    UIButtonControl,
} from "@omnigrid/core";

/** Scope of rows included in an export. */
export type ExportScope = "all" | "selected";

/** Resolved grid data passed to an export format serializer. */
export interface ExportData<T> {
    /** Requested row scope. */
    scope: ExportScope;
    /** Rows after filtering and sorting, before pagination, or all selected rows in source order. */
    rows: T[];
    /** Visible leaf columns with a field or value getter. */
    columns: ColumnLeafDef<T>[];
}

/** Metadata and serializer for a grid export format. */
export interface ExportFormat<T> {
    /** Stable format ID, such as `csv` or `xlsx`. */
    id: string;
    /** User-facing format name. */
    label: string;
    /** File extension without a leading period. */
    extension: string;
    /** MIME type used for the downloaded file. */
    mimeType: string;
    /** Serializes the supplied grid data to a browser-downloadable payload. */
    serialize: (data: ExportData<T>) => BlobPart;
}

/** Context provided to a custom renderer for an export button. */
export interface ExportButtonRenderContext<T> {
    /** Grid that owns the export plugin. */
    api: GridApi<T>;
    /** Format represented by the button. */
    format: ExportFormat<T>;
    /** Row scope represented by the button. */
    scope: ExportScope;
    /** Whether the action is currently unavailable. */
    disabled: boolean;
    /** Starts the configured export. */
    onExport: () => void;
}

/** Slot placement and appearance for one export scope. */
export interface ExportButtonOptions<T> {
    /** Grid slot that receives the button. */
    slot: SlotName;
    /** Alignment of the button within the slot. @default "end" */
    position?: SlotPosition;
    /** Order among other controls in the same slot position. @default 0 */
    priority?: number;
    /** Optional visible button text; omitted buttons show only the export icon. */
    text?: string;
    /** Hover tooltip; defaults to the action label when the button has no visible text. */
    tooltip?: string;
    /** Accessible name; defaults to a label derived from scope and format. */
    ariaLabel?: string;
    /** Icon name resolved by the grid icon registry. Set to `null` to hide the icon. @default "export" */
    icon?: string | null;
    /** Visual emphasis of the built-in button. @default "secondary" */
    variant?: UIButtonControl["variant"];
    /** Extra class names applied to the built-in button. */
    className?: string;
    /** Button width; defaults to `auto` rather than filling the slot. @default "auto" */
    width?: string;
    /** Returns framework-native slot content instead of the built-in icon button. */
    renderButton?: (context: ExportButtonRenderContext<T>) => SlotContent;
}

/** Configuration for the base CSV exporter and its optional slot buttons. */
export interface ExportPluginOptions<T = unknown> {
    /** Optional buttons to mount for each row scope. No UI is mounted when omitted. */
    buttons?: Partial<Record<ExportScope, ExportButtonOptions<T>>>;
    /** Base filename without requiring a particular extension. @default "grid" */
    filename?: string;
    /** CSV field delimiter; must be one character and cannot be a quote or line break. @default "," */
    delimiter?: string;
    /** Disable CSV quoting. Only use when values contain no delimiter, quote, or line break. @default false */
    suppressQuotes?: boolean;
    /** Prefix UTF-8 output with a BOM for spreadsheet compatibility. @default true */
    includeBom?: boolean;
    /** Prefix formula-like strings and headers to prevent spreadsheet formula execution. @default true */
    escapeFormulaInjection?: boolean;
}

declare module "@omnigrid/core" {
    interface PluginApiExtensions<T> {
        /** Returns export formats registered on the active ExportPlugin. */
        getExportFormats?: () => ExportFormat<T>[];
        /** Registers an additional export format, such as a licensed spreadsheet format. */
        registerExportFormat?: (format: ExportFormat<T>) => () => void;
        /** Downloads an export using a registered format and row scope. */
        downloadExport?: (formatId: string, scope?: ExportScope) => void;
        /** Serializes CSV text without initiating a browser download. */
        serializeCsv?: (scope?: ExportScope) => string;
    }
}
