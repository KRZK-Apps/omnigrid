import { Grid } from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import Harness from "./GroupHeaderHarness.svelte";

interface Row {
    id: string;
    solo: string;
    first: string;
    second: string;
}

describe("grouped column headers", () => {
    it("renders nested group rows, group snippets, and full-height standalone headers", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                if (this.matches(".omnigrid-horizontal-viewport")) return 640;
                if (this.matches(".omnigrid-vertical-scrollport")) return 16;
                return 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "clientHeight", {
            configurable: true,
            get(this: HTMLElement): number {
                if (this.matches(".omnigrid-horizontal-viewport")) return 360;
                if (this.matches(".omnigrid-vertical-scrollport")) return 328;
                return 0;
            },
        });
        const component = mount(Harness, {
            target,
            props: {
                onGridReady: (grid: Grid<Row>) => {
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
            const viewportData = grid.getViewportData();
            const rowHeight: number = grid.getState().headerRowHeight;
            expect(viewportData.headerRowCount).toBe(2);
            expect(target.querySelectorAll(".omnigrid-header-group-row")).toHaveLength(2);
            expect(target.querySelector(".outer-group-header")?.textContent).toBe("Group: Outer");
            expect(target.querySelector('.omnigrid-header-group-row [aria-colspan="2"]')).not.toBeNull();
            expect(target.querySelector('.omnigrid-header-group-row [aria-colspan="1"]')?.textContent).toBe("Inner");

            const standaloneHeader: HTMLElement | null = target.querySelector('.omnigrid-leaf-header-row [role="columnheader"]');
            expect(standaloneHeader?.textContent).toBe("Solo");
            expect(standaloneHeader?.style.top).toBe(`${-viewportData.headerRowCount * rowHeight}px`);
            expect(standaloneHeader?.style.height).toBe(`${(viewportData.headerRowCount + 1) * rowHeight}px`);
            expect(target.querySelector(".omnigrid-header-viewport")?.getAttribute("style")).toContain(
                `height: ${(viewportData.headerRowCount + 1) * rowHeight}px`,
            );
        } finally {
            await unmount(component);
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
        }

        expect(exposed.grid?.isDestroyed()).toBe(true);
    });
});
