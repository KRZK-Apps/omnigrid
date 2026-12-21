import { Grid } from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import OmniGrid from "../src/OmniGrid.svelte";
import type { SvelteGridOptions } from "../src/types.js";

interface Row {
    id: number;
    name: string;
}

function installViewportMeasurements(horizontalClientWidth: number = 640, horizontalRectWidth: number = 640): () => void {
    const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
    const originalOffsetWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    const originalGetBoundingClientRect: typeof HTMLElement.prototype.getBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
        configurable: true,
        get(this: HTMLElement): number {
            if (this.matches(".omnigrid-horizontal-viewport")) return horizontalClientWidth;
            if (this.matches(".omnigrid-vertical-scrollport")) return 16;
            return 0;
        },
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
        configurable: true,
        get(this: HTMLElement): number {
            if (this.matches(".omnigrid-horizontal-viewport")) return 360;
            if (this.matches(".omnigrid-vertical-scrollport")) return 328;
            if (this.matches("[data-sizing-parent='true']")) return 480;
            if (this.matches("[data-sizing-parent='collapsed']")) return 1;
            if (this.matches(".omnigrid-layout") && this.closest("[data-sizing-parent='true']")) return 480;
            return 0;
        },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
        configurable: true,
        get(this: HTMLElement): number {
            if (this.matches(".omnigrid-horizontal-viewport")) return horizontalClientWidth;
            if (this.matches(".omnigrid-vertical-scrollport")) return 16;
            return 0;
        },
    });
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
        if (this.matches(".omnigrid-horizontal-viewport")) {
            return DOMRect.fromRect({ width: horizontalRectWidth, height: 360 });
        }
        return originalGetBoundingClientRect.call(this);
    };

    return (): void => {
        if (originalClientWidth) {
            Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
        } else {
            delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
        }
        if (originalClientHeight) {
            Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
        } else {
            delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
        }
        if (originalOffsetWidth) {
            Object.defineProperty(HTMLElement.prototype, "offsetWidth", originalOffsetWidth);
        } else {
            delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth;
        }
        HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    };
}

function createOptions(): SvelteGridOptions<Row> {
    return {
        columns: [{ id: "name", field: "name", header: "Name", width: 120 }],
        data: [
            { id: 1, name: "Ada" },
            { id: 2, name: "Grace" },
        ],
        getRowId: (row: Row) => row.id,
    };
}

describe("OmniGrid sizing", () => {
    it("fills the parent by default and falls back to 300px when the parent has no height", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements();
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: { options: createOptions() },
        });

        try {
            flushSync();
            const root: HTMLElement | null = target.querySelector(".omnigrid-root");
            const layout: HTMLElement | null = target.querySelector(".omnigrid-layout");
            expect(root?.style.height).toBe("300px");
            expect(root?.style.display).toBe("flex");
            expect(root?.style.flexDirection).toBe("column");
            expect(layout?.style.height).toBe("100%");
            expect(layout?.style.flex).toBe("1 1 0px");
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("uses the supplied height in fixed mode", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements();
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: { options: createOptions(), sizingMode: "fixed", height: 480 },
        });

        try {
            flushSync();
            expect(target.querySelector<HTMLElement>(".omnigrid-root")?.style.height).toBe("480px");
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("infers fixed mode when a height is supplied without sizingMode", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements();
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: { options: createOptions(), height: 480 },
        });

        try {
            flushSync();
            expect(target.querySelector<HTMLElement>(".omnigrid-root")?.style.height).toBe("480px");
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("fills a parent with a bounded height", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements();
        const target: HTMLDivElement = document.createElement("div");
        target.dataset.sizingParent = "true";
        target.style.height = "480px";
        const component = mount(OmniGrid<Row>, {
            target,
            props: { options: createOptions(), sizingMode: "fill" },
        });

        try {
            flushSync();
            expect(target.querySelector<HTMLElement>(".omnigrid-root")?.style.height).toBe("480px");
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("uses the fill fallback when a bounded parent collapses before the grid layout gets height", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements();
        const target: HTMLDivElement = document.createElement("div");
        target.dataset.sizingParent = "collapsed";
        target.style.height = "1px";
        const component = mount(OmniGrid<Row>, {
            target,
            props: { options: createOptions(), sizingMode: "fill" },
        });

        try {
            flushSync();
            expect(target.querySelector<HTMLElement>(".omnigrid-root")?.style.height).toBe("300px");
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("sizes to content and enforces the minimum number of rows in auto mode", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements();
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: createOptions(),
                sizingMode: "auto",
                minHeight: 5,
                onGridReady: (grid: Grid<Row>): void => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            const viewport: HTMLElement | null = target.querySelector(".omnigrid-horizontal-viewport");
            if (!viewport) throw new Error("Horizontal viewport was not rendered");
            const viewportData = grid.getViewportData();
            const headerHeight: number = grid.getState().headerRowHeight * (viewportData.headerRowCount + 1);
            expect(target.querySelector<HTMLElement>(".omnigrid-root")?.style.height).toBe("");
            expect(viewport.style.height).toBe(`${viewportData.totalHeight + headerHeight}px`);
            expect(viewport.style.minHeight).toBe(`${headerHeight + 5 * grid.getState().rowHeight}px`);
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("caps auto mode at 600px and keeps the remaining rows scrollable", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements();
        const target: HTMLDivElement = document.createElement("div");
        const rows: Row[] = Array.from({ length: 100 }, (_value: unknown, index: number) => ({
            id: index + 1,
            name: `Row ${index + 1}`,
        }));
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: { ...createOptions(), data: rows },
                sizingMode: "auto",
                onGridReady: (grid: Grid<Row>): void => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            const viewport: HTMLElement | null = target.querySelector(".omnigrid-horizontal-viewport");
            const scrollport: HTMLElement | null = target.querySelector(".omnigrid-vertical-scrollport");
            if (!viewport || !scrollport) throw new Error("Grid viewports were not rendered");
            const viewportData = grid.getViewportData();
            const headerHeight: number = grid.getState().headerRowHeight * (viewportData.headerRowCount + 1);
            expect(viewportData.totalHeight).toBeGreaterThan(600);
            expect(viewport.style.height).toBe("600px");
            expect(scrollport.style.height).toBe(`${Math.min(viewportData.totalHeight, 600 - headerHeight)}px`);
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("preserves fractional viewport width when measuring the grid", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements(640, 639.6);
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: createOptions(),
                sizingMode: "auto",
                onGridReady: (grid: Grid<Row>): void => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            expect(grid.getState().viewport.width).toBeCloseTo(639.6, 5);
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });

    it("hides horizontal scrolling when rounded flex columns fit a fractional viewport", async () => {
        const restoreViewportMeasurements: () => void = installViewportMeasurements(640, 639.6);
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    ...createOptions(),
                    columns: [
                        { id: "first", field: "name", header: "First", flex: 1, minWidth: 100 },
                        { id: "second", field: "name", header: "Second", flex: 1, minWidth: 100 },
                    ],
                },
                sizingMode: "auto",
                onGridReady: (grid: Grid<Row>): void => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            const viewport: HTMLElement | null = target.querySelector(".omnigrid-horizontal-viewport");
            if (!viewport) throw new Error("Horizontal viewport was not rendered");
            expect(grid.getState().viewport.width).toBeCloseTo(639.6, 5);
            expect(grid.getViewportData().totalWidth).toBe(640);
            expect(viewport.style.overflowX).toBe("hidden");
        } finally {
            await unmount(component);
            restoreViewportMeasurements();
        }
    });
});
