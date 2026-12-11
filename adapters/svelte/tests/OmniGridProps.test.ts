import { Grid } from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import Harness from "./GridPropsHarness.svelte";

interface Row {
    id: string;
    name: string;
}

describe("OmniGrid option props", () => {
    it("applies replaced data options to the existing core grid", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { grid: Grid<Row> | null } = { grid: null };
        const originalClientWidth: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientWidth",
        );
        const originalClientHeight: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "clientHeight",
        );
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
                initialOptions: {
                    columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                    data: [{ id: "1", name: "Ada" }],
                },
                onGridReady: (grid: Grid<Row>) => {
                    exposed.grid = grid;
                },
            },
        });

        try {
            flushSync();
            expect(exposed.grid?.getRows()).toHaveLength(1);
            target.querySelector("button")?.click();
            flushSync();

            expect(exposed.grid?.getRows()).toHaveLength(2);
            expect(target.textContent).toContain("Grace");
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
