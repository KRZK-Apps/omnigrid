import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import type { ColumnDef as CoreColumnDef } from "@omnigrid/core";
import type { SvelteGridOptions } from "../src/types.js";
import OmniGrid from "../src/OmniGrid.svelte";

interface Row {
    id: number;
    name: string;
}

describe("Svelte column types", () => {
    it("accepts core column definitions for renderer-neutral schemas", () => {
        const coreColumns: CoreColumnDef<Row>[] = [
            {
                id: "details",
                header: "Details",
                children: [{ id: "name", header: "Name", field: "name" }],
            },
        ];
        const options: SvelteGridOptions<Row> = { columns: coreColumns };

        expect(options.columns).toBe(coreColumns);
    });
});

describe("OmniGrid adapter API", () => {
    it("accepts React-style direct grid props, object styles, and border radius", async () => {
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
                    data: [{ id: 2, name: "Legacy value" }],
                },
                columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
                data: [{ id: 1, name: "Ada" }],
                getRowId: (row: Row) => row.id,
                height: 360,
                borderRadius: 12,
                style: {
                    backgroundColor: "rgb(1, 2, 3)",
                    height: 900,
                    padding: 4,
                    zIndex: 2,
                },
            },
        });

        try {
            flushSync();
            const root: HTMLElement | null = target.querySelector(".omnigrid-root");
            const layout: HTMLElement | null = target.querySelector(".omnigrid-layout");
            const cell: HTMLElement | null = target.querySelector('[data-pool-layer-name="center"] [data-column-id="name"]');

            expect(cell?.textContent).toBe("Ada");
            expect(root?.style.getPropertyValue("--omnigrid-border-radius")).toBe("12px");
            expect(layout?.style.backgroundColor).toBe("rgb(1, 2, 3)");
            expect(layout?.style.padding).toBe("4px");
            expect(layout?.style.zIndex).toBe("2");
            expect(layout?.style.height).toBe("360px");
            expect(root?.style.height).toBe("360px");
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

    it("uses object-style height as the fill height, matching React", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const component = mount(OmniGrid<Row>, {
            target,
            props: {
                sizingMode: "fill",
                style: { height: 240 },
            },
        });

        try {
            flushSync();
            const root: HTMLElement | null = target.querySelector(".omnigrid-root");
            const layout: HTMLElement | null = target.querySelector(".omnigrid-layout");

            expect(root?.style.height).toBe("240px");
            expect(layout?.style.height).toBe("240px");
        } finally {
            await unmount(component);
        }
    });
});
