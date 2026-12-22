import { Grid } from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import OmniGrid from "../src/OmniGrid.svelte";

interface Row {
    id: string;
    value: string;
}

describe("OmniGrid row animation", () => {
    it("animates rows when processed data changes position", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
        const originalAnimate: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "animate");
        let animationCount: number = 0;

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
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: function (
                this: HTMLElement,
                _keyframes: Keyframe[] | PropertyIndexedKeyframes,
                _options?: number | KeyframeAnimationOptions,
            ): Animation {
                animationCount += 1;
                const animation: Partial<Animation> = { cancel: (): void => {} };
                return animation as Animation;
            },
        });

        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const initialRows: Row[] = [
            { id: "row-1", value: "First" },
            { id: "row-2", value: "Second" },
        ];
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [{ id: "value", field: "value", header: "Value", width: 220 }],
                    data: initialRows,
                    getRowId: (row: Row) => row.id,
                    animateRows: true,
                },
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
            grid.setData([...initialRows].reverse());
            flushSync();

            expect(animationCount).toBeGreaterThan(0);
        } finally {
            await unmount(component);
            if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
            if (originalClientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", originalClientHeight);
            else delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
            if (originalAnimate) Object.defineProperty(HTMLElement.prototype, "animate", originalAnimate);
            else delete (HTMLElement.prototype as { animate?: typeof HTMLElement.prototype.animate }).animate;
        }
    });
});
