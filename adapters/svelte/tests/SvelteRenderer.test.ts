import { Grid } from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import Harness from "./SvelteRendererHarness.svelte";
import { snippetCellLifecycle } from "./snippetCellLifecycle.js";

interface Row {
    id: number;
    name: string;
}

describe("Svelte-native renderers", () => {
    it("renders snippet cells and headers, then updates snippet params after pooled row reuse", async () => {
        snippetCellLifecycle.mounted = 0;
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
            expect(target.querySelector('[role="columnheader"]')?.textContent).toBe("Custom Name");
            expect(target.querySelector('[role="gridcell"] strong')?.textContent).toBe("Row 0 (0)");
            const initialSnippetMounts: number = snippetCellLifecycle.mounted;
            expect(initialSnippetMounts).toBeGreaterThan(0);

            const verticalViewport: HTMLElement | null = target.querySelector('[data-vertical-scroll-viewport="true"]');
            if (!verticalViewport) throw new Error("Vertical scroll viewport was not rendered");
            verticalViewport.scrollTop = 320_000;
            verticalViewport.dispatchEvent(new Event("scroll"));
            flushSync();
            const warmedSnippetMounts: number = snippetCellLifecycle.mounted;
            expect(warmedSnippetMounts).toBeGreaterThanOrEqual(initialSnippetMounts);

            verticalViewport.scrollTop = 640_000;
            verticalViewport.dispatchEvent(new Event("scroll"));
            flushSync();
            expect(snippetCellLifecycle.mounted).toBe(warmedSnippetMounts);

            const grid: Grid<Row> =
                exposed.grid ??
                (() => {
                    throw new Error("Grid instance was not exposed by the component");
                })();
            const visibleRange = grid.getViewportData().visibleRowRange;
            const visibleRow: HTMLElement | undefined = Array.from(target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row")).find((row) => {
                const index: number = Number(row.dataset.rowIndex);
                return index >= visibleRange.start && index < visibleRange.end;
            });
            expect(visibleRow).toBeDefined();
            expect(visibleRow?.querySelector("strong")?.textContent).toBe(`Row ${visibleRow?.dataset.rowIndex} (${visibleRow?.dataset.rowIndex})`);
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
