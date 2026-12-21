import type {
    CellRenderParams,
    ColumnLeafDef,
    ColumnStyle,
    ColumnStyleParams,
    RowStyle,
} from "@omnigrid/core";

/**
 * Column-level presentation resolved once for the entire column across the dataset.
 *
 * @api
 */
export interface ResolvedColumnPresentation {
    /** Space-separated CSS class names for the column body. */
    classes: string;
    /** Inline styles applied to every cell of the column. */
    style: ColumnStyle;
}

/**
 * Collects dataset values only when a column-level presentation callback needs them.
 *
 * @param column - Leaf column definition.
 * @param getData - Returns the processed rows only when required.
 * @param getValue - Resolves the value for a row and column.
 * @returns Values for data-dependent presentation, or an empty array otherwise.
 * @internal
 */
export function getColumnPresentationValues<T>(
    column: ColumnLeafDef<T>,
    getData: () => T[],
    getValue: (row: T, column: ColumnLeafDef<T>) => unknown,
): unknown[] {
    const needsValues: boolean =
        column.getColumnStyle !== undefined ||
        column.getColumnClass !== undefined ||
        Object.keys(column.columnClassRules ?? {}).length > 0;
    if (!needsValues) return [];
    return getData().map((row: T): unknown => getValue(row, column));
}

/**
 * Resolves column-level presentation once for the entire column across the entire dataset.
 *
 * Evaluates `getColumnStyle`, `getColumnClass`, and `columnClassRules`.
 *
 * @param column - Leaf column definition.
 * @param params - Contextual column presentation parameters with full column values.
 * @returns Pre-resolved classes and styles for the column.
 * @api
 */
export function resolveColumnPresentation<T>(
    column: ColumnLeafDef<T>,
    params: ColumnStyleParams<T>,
): ResolvedColumnPresentation {
    const dynamicColumnClass: string | undefined = column.getColumnClass?.(params);
    const ruleClasses: string[] = Object.entries(column.columnClassRules ?? {})
        .filter(([, predicate]: [string, (p: ColumnStyleParams<T>) => boolean]) => predicate(params))
        .map(([ruleClass]: [string, (p: ColumnStyleParams<T>) => boolean]) => ruleClass);

    const classes: string = [...ruleClasses, dynamicColumnClass].filter(Boolean).join(" ");

    const style: ColumnStyle = {
        ...(column.getColumnStyle?.(params) ?? {}),
    };

    return { classes, style };
}

/**
 * Resolves the combined CSS classes for a leaf cell by combining the precomputed
 * column classes with per-cell class definitions.
 *
 * @param column - Leaf column definition.
 * @param params - Contextual cell render parameters.
 * @param precomputedColumnClasses - Pre-resolved column classes (optional).
 * @returns Space-separated list of CSS class names.
 * @api
 */
export function resolveCellClasses<T>(
    column: ColumnLeafDef<T>,
    params: CellRenderParams<T>,
    precomputedColumnClasses?: string,
): string {
    const cellClass: string | undefined = typeof column.cellClass === "function" ? column.cellClass(params) : column.cellClass;
    const dynamicCellClass: string | undefined = column.getCellClass?.(params);
    const cellRuleClasses: string[] = Object.entries(column.cellClassRules ?? {})
        .filter(([, predicate]: [string, (p: CellRenderParams<T>) => boolean]) => predicate(params))
        .map(([ruleClass]: [string, (p: CellRenderParams<T>) => boolean]) => ruleClass);

    return [precomputedColumnClasses, cellClass, ...cellRuleClasses, dynamicCellClass].filter(Boolean).join(" ");
}

/**
 * Resolves the inline styles for a leaf cell by cascading precomputed column styles
 * and cell-level style definitions. Cell-level styles take precedence over column styles.
 *
 * @param column - Leaf column definition.
 * @param params - Contextual cell render parameters.
 * @param precomputedColumnStyle - Pre-resolved column style (optional).
 * @returns Combined inline style object.
 * @api
 */
export function resolveCellStyle<T>(
    column: ColumnLeafDef<T>,
    params: CellRenderParams<T>,
    precomputedColumnStyle?: ColumnStyle,
): RowStyle {
    return {
        ...(precomputedColumnStyle ?? {}),
        ...(column.cellStyle ?? {}),
        ...(column.getCellStyle?.(params) ?? {}),
    };
}