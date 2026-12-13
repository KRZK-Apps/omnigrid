import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import OmniGrid from "../src/OmniGrid.svelte";

interface Row {
    id: number;
    first: string;
    second: string;
    third: string;
}

describe("OmniGrid column spans", () => {
    it("renders a span origin across its covered columns", async () => {
        const target: HTMLDivElement = document.createElement("div");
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
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                options: {
                    columns: [
                        { id: "first", field: "first", header: "First", width: 100 },
                        { id: "second", field: "second", header: "Second", width: 120, colSpan: () => 2 },
                        { id: "third", field: "third", header: "Third", width: 80 },
                    ],
                    data: [{ id: 1, first: "A", second: "Merged value", third: "C" }],
                    getRowId: (row: Row) => row.id,
                },
            },
        });

        try {
            flushSync();
            const row: HTMLElement | null = target.querySelector('[data-pool-layer-name="center"] [data-row-index="0"]');
            if (!row) throw new Error("Central pooled row was not rendered");
            const origin: HTMLElement | null = row.querySelector('[data-column-id="second"]');
            const covered: HTMLElement | null = row.querySelector('[data-column-id="third"]');

            expect(origin?.style.width).toBe("200px");
            expect(origin?.textContent).toBe("Merged value");
            expect(covered).toBeNull();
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
    });
});
