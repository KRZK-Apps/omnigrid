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
        const originalOffsetWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
        let scrollbarWidth: number = 0;
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement): number {
                if (this.matches(".omnigrid-horizontal-viewport")) return 640;
                if (this.matches(".omnigrid-vertical-scrollport")) return 16 - scrollbarWidth;
                return 0;
            },
        });
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
            configurable: true,
            get(this: HTMLElement): number {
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
            const leftHeaderPane: HTMLElement | null = target.querySelector(".omnigrid-header-stack .omnigrid-pinned-left");
            const rightHeaderPane: HTMLElement | null = target.querySelector(".omnigrid-header-stack .omnigrid-pinned-right");
            const centerHeaderPane: HTMLElement | null = target.querySelector(".omnigrid-header-stack .omnigrid-scrollable");
            const headerScrollbarCap: HTMLElement | null = target.querySelector(".omnigrid-header-scrollbar-cap");
            const leftPane: HTMLElement | null = target.querySelector('[data-row-content="true"] .omnigrid-pinned-left');
            const centerPane: HTMLElement | null = target.querySelector('[data-row-content="true"] .omnigrid-scrollable');
            const rightPane: HTMLElement | null = target.querySelector('[data-row-content="true"] .omnigrid-pinned-right');
            const rowContent: HTMLElement | null = target.querySelector('[data-row-content="true"]');
            const leftCell: HTMLElement | null = target.querySelector('[data-pool-layer-name="left"] [role="gridcell"]');
            const centerCell: HTMLElement | null = target.querySelector('[data-pool-layer-name="center"] [role="gridcell"]');
            const rightCell: HTMLElement | null = target.querySelector('[data-pool-layer-name="right"] [role="gridcell"]');

            expect(leftHeaderPane?.style.position).toBe("sticky");
            expect(leftHeaderPane?.style.left).toBe("0px");
            expect(rightHeaderPane?.style.position).toBe("sticky");
            expect(rightHeaderPane?.style.right).toBe("0px");
            expect(centerHeaderPane?.classList.contains("omnigrid-scrollable-has-pinned-right")).toBe(false);
            expect(headerScrollbarCap?.style.flexBasis).toBe("0px");
            expect(headerScrollbarCap?.style.position).toBe("sticky");
            expect(headerScrollbarCap?.style.right).toBe("0px");
            expect(leftPane?.style.position).toBe("sticky");
            expect(leftPane?.style.left).toBe("0px");
            expect(rightPane?.style.position).toBe("sticky");
            expect(centerPane?.classList.contains("omnigrid-scrollable-has-pinned-right")).toBe(true);
            expect(leftCell?.textContent).toBe("Left 0");
            expect(centerCell?.textContent).not.toContain("Left 0");
            expect(centerCell?.textContent).not.toContain("Right 0");
            expect(rightCell?.textContent).toBe("Right 0");

            const centerRow: HTMLElement | null = target.querySelector('[data-pool-layer-name="center"] .omnigrid-row[data-row-index="0"]');
            const rightRow: HTMLElement | null = target.querySelector('[data-pool-layer-name="right"] .omnigrid-row[data-row-index="0"]');
            const rowFragments: HTMLElement[] = Array.from(target.querySelectorAll<HTMLElement>('.omnigrid-row[data-row-index="0"]'));
            if (!centerRow || !rightRow) throw new Error("Pinned row fragments were not rendered");
            expect(rowFragments).toHaveLength(3);
            expect(rowFragments.every((row: HTMLElement) => row.classList.contains("omnigrid-row-selected"))).toBe(true);

            centerRow.dispatchEvent(new MouseEvent("mouseenter"));
            expect(
                rowFragments.every((row: HTMLElement) => row.classList.contains("omnigrid-row-selected") && row.classList.contains("omnigrid-row-hover")),
            ).toBe(true);
            centerRow.dispatchEvent(new MouseEvent("mouseleave", { relatedTarget: rightRow }));
            expect(rowFragments.every((row: HTMLElement) => row.classList.contains("omnigrid-row-hover"))).toBe(true);
            rightRow.dispatchEvent(new MouseEvent("mouseleave", { relatedTarget: document.body }));
            expect(
                rowFragments.every((row: HTMLElement) => row.classList.contains("omnigrid-row-selected") && !row.classList.contains("omnigrid-row-hover")),
            ).toBe(true);

            const horizontalViewport: HTMLElement | null = target.querySelector('[data-horizontal-scroll-viewport="true"]');
            if (!horizontalViewport) throw new Error("Horizontal scroll viewport was not rendered");
            scrollbarWidth = 10;
            horizontalViewport.scrollLeft = 900;
            horizontalViewport.dispatchEvent(new Event("scroll"));
            flushSync();

            expect(grid.getScrollPosition().scrollLeft).toBe(900);
            expect(target.querySelector<HTMLElement>(".omnigrid-header-stack .omnigrid-pinned-left")?.style.position).toBe("sticky");
            expect(rightHeaderPane?.style.position).toBe("sticky");
            expect(rightHeaderPane?.style.right).toBe("10px");
            expect(target.querySelector<HTMLElement>(".omnigrid-header-scrollbar-cap")?.style.flexBasis).toBe("10px");
            expect(rowContent?.style.width).toBe(`${grid.getViewportData().totalWidth + 10}px`);
            expect(target.querySelector<HTMLElement>(".omnigrid-header-viewport")?.style.width).toBe(`${grid.getViewportData().totalWidth + 10}px`);
            expect(target.querySelector('[data-pool-layer-name="left"] [role="gridcell"]')?.textContent).toBe("Left 0");
            expect(target.querySelector('[data-pool-layer-name="right"] [role="gridcell"]')?.textContent).toBe("Right 0");
            expect(target.querySelector<HTMLElement>('[data-pool-layer-name="left"] [role="gridcell"]')?.style.left).toBe("0px");
            expect(target.querySelector<HTMLElement>('[data-pool-layer-name="right"] [role="gridcell"]')?.style.left).toBe("0px");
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
            if (originalOffsetWidth) {
                Object.defineProperty(HTMLElement.prototype, "offsetWidth", originalOffsetWidth);
            } else {
                delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth;
            }
        }

        expect(exposed.grid?.isDestroyed()).toBe(true);
    });
});
