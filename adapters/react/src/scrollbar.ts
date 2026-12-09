const DEFAULT_VERTICAL_SCROLLBAR_WIDTH: number = 16;

export function resolveVerticalScrollbarWidth(measuredWidth: number): number {
    return measuredWidth > 0 ? measuredWidth : DEFAULT_VERTICAL_SCROLLBAR_WIDTH;
}
