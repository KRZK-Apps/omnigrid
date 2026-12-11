import type { ColumnGroupDef, ColumnGroupViewport, ViewportData } from "@omnigrid/core";

type VirtualColumn<T> = ViewportData<T>["columns"][number] | ViewportData<T>["pinnedLeftColumns"][number] | ViewportData<T>["pinnedRightColumns"][number];

interface GroupHeaderSegment<T> {
    group: ColumnGroupDef<T>;
    left: number;
    width: number;
    columnCount: number;
}

export function computeGroupSegments<T>(
    columnGroups: ColumnGroupViewport<T>[],
    columns: VirtualColumn<T>[],
    depth: number,
    originX: number,
): GroupHeaderSegment<T>[] {
    const segments: GroupHeaderSegment<T>[] = [];

    for (const groupView of columnGroups) {
        if (groupView.depth !== depth) continue;

        let start: number | null = null;
        let end: number = 0;
        let columnCount: number = 0;
        let previousIndex: number | null = null;

        const flush = (): void => {
            if (start === null) return;
            segments.push({ group: groupView.group, left: start - originX, width: end - start, columnCount });
        };

        for (const column of columns) {
            const inside: boolean = column.index >= groupView.startIndex && column.index < groupView.endIndex;
            if (inside) {
                if (start === null) {
                    start = column.offset;
                    end = column.offset + column.width;
                    columnCount = 1;
                } else if (previousIndex === column.index - 1) {
                    end = column.offset + column.width;
                    columnCount += 1;
                } else {
                    flush();
                    start = column.offset;
                    end = column.offset + column.width;
                    columnCount = 1;
                }
                previousIndex = column.index;
            } else if (start !== null) {
                flush();
                start = null;
                end = 0;
                columnCount = 0;
                previousIndex = null;
            }
        }

        flush();
    }

    return segments;
}
