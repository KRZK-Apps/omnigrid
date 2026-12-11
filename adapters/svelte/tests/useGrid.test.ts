import { flushSync, mount, unmount } from "svelte";
import type { Grid } from "@omnigrid/core";
import { describe, expect, it } from "vitest";

import type { UseGridResult } from "../src/useGrid.svelte.js";
import Harness from "./GridHarness.svelte";

interface Row {
    id: string;
    name: string;
}

describe("useGrid", () => {
    it("publishes structural state changes and destroys its grid with the component", async () => {
        const target: HTMLDivElement = document.createElement("div");
        const exposed: { controller: UseGridResult<Row> | null } = { controller: null };
        const component: ReturnType<typeof mount> = mount(Harness, {
            target,
            props: {
                options: {
                    columns: [{ id: "name", field: "name", header: "Name" }],
                    data: [{ id: "1", name: "Ada" }],
                },
                onGrid: (instance: UseGridResult<Row>) => {
                    exposed.controller = instance;
                },
            },
        });
        flushSync();
        const controller: UseGridResult<Row> = exposed.controller ?? (() => {
            throw new Error("Grid instance was not exposed by the harness");
        })();
        const grid: Grid<Row> = controller.grid;

        expect(target.querySelector("output")?.textContent).toBe("1");

        grid.setData([
            { id: "1", name: "Ada" },
            { id: "2", name: "Grace" },
        ]);
        flushSync();
        expect(target.querySelector("output")?.textContent).toBe("2");

        controller.update({
            columns: [
                { id: "name", field: "name", header: "Name" },
                { id: "id", field: "id", header: "Identifier" },
            ],
            data: [
                { id: "1", name: "Ada" },
                { id: "2", name: "Grace" },
                { id: "3", name: "Lin" },
            ],
            rowHeight: 48,
        });
        flushSync();
        expect(target.querySelector("output")?.textContent).toBe("3");
        expect(grid.getState().columns.map((column) => column.id)).toEqual(["name", "id"]);
        expect(grid.getState().rowHeight).toBe(48);

        await unmount(component);
        expect(grid.isDestroyed()).toBe(true);
    });
});
