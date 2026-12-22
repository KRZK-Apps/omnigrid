import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { ColumnDef } from "@omnigrid/core";
import { describe, expect, it } from "vitest";

import { OmniGrid } from "./OmniGrid.js";
import { resolveVerticalScrollbarWidth } from "./scrollbar.js";
import type { GridProps } from "./types.js";

interface Row {
    id: string;
}

const columns: ColumnDef<Row>[] = [];
const data: Row[] = [];
const groupedColumns: ColumnDef<Row>[] = [
    {
        id: "outer",
        header: "Outer",
        children: [
            {
                id: "inner",
                header: "Inner",
                children: [{ id: "id", field: "id", header: "ID" }],
            },
        ],
    },
];

function renderGrid(props: GridProps<Row>): string {
    return renderToStaticMarkup(createElement(OmniGrid<Row>, props));
}

describe("OmniGrid sizing", () => {
    it("leaves a column header blank when it is omitted", () => {
        const html: string = renderGrid({
            columns: [{ id: "actions", width: 40 }],
            data: [{ id: "row" }],
            height: 480,
        });

        expect(html).toContain('class="omnigrid-header-label"');
        expect(html).not.toContain(">actions<");
    });

    it("fills the parent by default", () => {
        const html: string = renderGrid({ columns, data });

        expect(html).toContain('class="omnigrid-layout" style="height:100%;flex:1 1 0;min-height:0;position:relative"');
        expect(html).toContain('class="omnigrid"');
    });

    it("uses the height prop for fixed sizing", () => {
        const html: string = renderGrid({ columns, data, height: 480 });

        expect(html).toContain('class="omnigrid-layout" style="height:480px;position:relative"');
    });

    it("uses content height in auto mode instead of style.height", () => {
        const html: string = renderGrid({ columns, data, sizingMode: "auto", style: { height: 480 } });

        expect(html).not.toContain('class="omnigrid-layout" style="height:480px');
        expect(html).toContain("min-height:128px");
    });

    it("caps auto mode at 600px and keeps the remaining rows scrollable", () => {
        const rows: { id: string }[] = Array.from({ length: 100 }, (_value: unknown, index: number) => ({ id: String(index) }));
        const html: string = renderGrid({
            columns: [{ id: "id", field: "id", header: "ID" }],
            data: rows,
            sizingMode: "auto",
        });

        const horizontalViewportStyle: RegExpMatchArray | null = html.match(
            /data-horizontal-scroll-viewport="true"[^>]*style="([^"]*)"/,
        );
        const rowContentStyle: RegExpMatchArray | null = html.match(/data-row-content="true" style="([^"]*)"/);
        const verticalScrollportStyle: RegExpMatchArray | null = html.match(
            /data-vertical-scroll-viewport="true"[^>]*style="([^"]*)"/,
        );
        const horizontalViewportHeight: RegExpMatchArray | null = horizontalViewportStyle?.[1].match(/(?:^|;)height:(\d+)px/) ?? null;
        const rowContentHeight: RegExpMatchArray | null = rowContentStyle?.[1].match(/(?:^|;)height:(\d+)px/) ?? null;
        const verticalScrollportHeight: RegExpMatchArray | null = verticalScrollportStyle?.[1].match(/(?:^|;)height:(\d+)px/) ?? null;
        if (!horizontalViewportHeight || !rowContentHeight || !verticalScrollportHeight) {
            throw new Error("Auto-sized viewport elements were not rendered");
        }

        expect(Number(horizontalViewportHeight[1])).toBe(600);
        expect(Number(rowContentHeight[1])).toBeGreaterThan(600);
        expect(Number(verticalScrollportHeight[1])).toBeLessThan(600);
    });
});

describe("OmniGrid scrolling", () => {
    it("uses the measured scrollbar width instead of reserving an extra pixel", () => {
        expect(resolveVerticalScrollbarWidth(15)).toBe(15);
    });

    it("reserves the default width when the native scrollbar has not been measured", () => {
        expect(resolveVerticalScrollbarWidth(0)).toBe(16);
    });

    it("allows header rows to use a height independent of body rows", () => {
        const html: string = renderGrid({
            columns: groupedColumns,
            data: [{ id: "row" }],
            height: 480,
            rowHeight: 40,
            headerRowHeight: 30,
            scale: 1.5,
        });

        expect(html).toContain('class="omnigrid-header" style="height:135px;');
        expect(html).toContain('class="omnigrid-header-row omnigrid-header-group-row" style="height:45px;');
        expect(html).toContain("top:45px");
        expect(html).toContain("top:90px");
    });

    it("keeps header and rows in the shared horizontal viewport", () => {
        const html: string = renderGrid({
            columns: groupedColumns,
            data: [{ id: "row" }],
            height: 480,
            rowHeight: 40,
        });
        const scrollerIndex: number = html.indexOf('data-horizontal-scroll-viewport="true"');
        const headerIndex: number = html.indexOf('class="omnigrid-header');
        const rowContentIndex: number = html.indexOf('data-row-content="true"');
        const verticalScrollerIndex: number = html.indexOf('data-vertical-scroll-viewport="true"');

        expect(headerIndex).toBeGreaterThanOrEqual(0);
        expect(scrollerIndex).toBeLessThan(headerIndex);
        expect(headerIndex).toBeLessThan(rowContentIndex);
        expect(rowContentIndex).toBeLessThan(verticalScrollerIndex);
        expect(html.match(/omnigrid-header-group-row/g)).toHaveLength(2);
        expect(html).toContain("height:120px");
        expect(html).toContain("overflow-y:auto");
    });
});

describe("OmniGrid accessibility", () => {
    it("places header and body row groups in a named table", () => {
        const html: string = renderGrid({
            columns: groupedColumns,
            data: [{ id: "row" }],
            ariaLabel: "Example records",
            height: 480,
        });

        const tableIndex: number = html.indexOf('<div role="table" aria-label="Example records"');
        const headerRowGroupIndex: number = html.indexOf('<div role="rowgroup">', tableIndex);
        const bodyRowGroupIndex: number = html.indexOf('data-pool-layer="true" role="rowgroup"', tableIndex);

        expect(tableIndex).toBeGreaterThanOrEqual(0);
        expect(headerRowGroupIndex).toBeGreaterThan(tableIndex);
        expect(bodyRowGroupIndex).toBeGreaterThan(headerRowGroupIndex);
    });
});
