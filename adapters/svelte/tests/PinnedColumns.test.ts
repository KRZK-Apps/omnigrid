import { Grid } from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import Harness from "./PinnedColumnsHarness.svelte";

interface Row {
    id: number;
    left: string;
    centerA: string;
    centerB: string;
    centerC: string;
    centerD: string;
    right: string;
}

describe("pinned columns", () => {
    it("keeps pinned panes separate from the horizontally virtualized center layer", async () => {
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
            const leftPane: HTMLElement | null = target.querySelector('[data-row-content="true"] .omnigrid-pinned-left');
            const rightPane: HTMLElement | null = target.querySelector('[data-row-content="true"] .omnigrid-pinned-right');
            const leftCell: HTMLElement | null = target.querySelector('[data-pool-layer-name="left"] [role="cell"]');
            const centerCell: HTMLElement | null = target.querySelector('[data-pool-layer-name="center"] [role="cell"]');
            const rightCell: HTMLElement | null = target.querySelector('[data-pool-layer-name="right"] [role="cell"]');

            expect(leftPane?.style.position).toBe("sticky");
            expect(leftPane?.style.left).toBe("0px");
            expect(rightPane?.style.position).toBe("sticky");
            expect(leftCell?.textContent).toBe("Left 0");
            expect(centerCell?.textContent).not.toContain("Left 0");
            expect(centerCell?.textContent).not.toContain("Right 0");
            expect(rightCell?.textContent).toBe("Right 0");

            const horizontalViewport: HTMLElement | null = target.querySelector('[data-horizontal-scroll-viewport="true"]');
            if (!horizontalViewport) throw new Error("Horizontal scroll viewport was not rendered");
            horizontalViewport.scrollLeft = 900;
            horizontalViewport.dispatchEvent(new Event("scroll"));
            flushSync();

            expect(grid.getScrollPosition().scrollLeft).toBe(900);
            expect(target.querySelector('[data-pool-layer-name="left"] [role="cell"]')?.textContent).toBe("Left 0");
            expect(target.querySelector('[data-pool-layer-name="right"] [role="cell"]')?.textContent).toBe("Right 0");
            expect(target.querySelector<HTMLElement>('[data-pool-layer-name="left"] [role="cell"]')?.style.left).toBe("0px");
            expect(target.querySelector<HTMLElement>('[data-pool-layer-name="right"] [role="cell"]')?.style.left).toBe("0px");
            expect(grid.getViewportData().pinnedLeftColumns).toHaveLength(1);
            expect(grid.getViewportData().pinnedRightColumns).toHaveLength(1);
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
