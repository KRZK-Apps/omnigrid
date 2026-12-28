import { getCellValue } from "@omnigrid/core";

import type { CsvExportData, CsvExportPluginOptions } from "./types.js";

/** Serializes resolved grid values as RFC 4180-style comma-separated text. */
export function serializeCsv<T>(
    data: CsvExportData<T>,
    options: Pick<
        CsvExportPluginOptions<T>,
        "delimiter" | "suppressQuotes" | "includeBom" | "escapeFormulaInjection"
    > = {},
): string {
    const delimiter: string = options.delimiter ?? ",";
    validateCsvDelimiter(delimiter);

    const suppressQuotes: boolean = options.suppressQuotes ?? false;
    const escapeFormulaInjection: boolean = options.escapeFormulaInjection ?? true;
    const rows: string[][] = [
        data.columns.map((column) => {
            const header: string = column.header ?? String(column.field ?? column.id);
            return escapeCsvField(escapeFormulaText(header, escapeFormulaInjection), delimiter, suppressQuotes);
        }),
        ...data.rows.map((row: T) =>
            data.columns.map((column) => {
                const rawValue: unknown = getCellValue(row, column);
                const formattedValue: unknown =
                    rawValue === null || rawValue === undefined
                        ? ""
                        : column.valueFormatter
                          ? column.valueFormatter(rawValue)
                          : rawValue;
                let text: string = toCsvText(formattedValue);
                if (typeof rawValue === "string") text = escapeFormulaText(text, escapeFormulaInjection);
                return escapeCsvField(text, delimiter, suppressQuotes);
            }),
        ),
    ];
    const csv: string = rows.map((row: string[]) => row.join(delimiter)).join("\r\n");
    return (options.includeBom ?? true) ? `\uFEFF${csv}` : csv;
}

function escapeFormulaText(value: string, enabled: boolean): string {
    return enabled && /^[\t\r\n ]*(?:[=+\-@＝＋－＠]|\t|\r|\n)/u.test(value) ? `'${value}` : value;
}

/** Validates the one-character delimiter accepted by CSV serialization. */
export function validateCsvDelimiter(delimiter: string): void {
    if (Array.from(delimiter).length !== 1 || delimiter === "\"" || /[\r\n]/.test(delimiter)) {
        throw new Error("CSV delimiter must be one character and cannot be a quote or line break");
    }
}

function toCsvText(value: unknown): string {
    if (value === null || value === undefined) return "";
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
        return String(value);
    }
    if (typeof value === "object") return JSON.stringify(value) ?? "";
    return String(value);
}

function escapeCsvField(value: string, delimiter: string, suppressQuotes: boolean): string {
    if (suppressQuotes) return value;
    if (value.includes(delimiter) || value.includes("\"") || /[\r\n]/.test(value)) {
        return `"${value.replace(/"/g, "\"\"")}"`;
    }
    return value;
}
