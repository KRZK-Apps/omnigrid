import { describe, expect, it, vi } from "vitest";

import { GridActionRegistry } from "./actions.js";
import type { GridAction } from "./types.js";

describe("GridActionRegistry", () => {
    it("returns actions in priority order and notifies affected surfaces", () => {
        const onChange = vi.fn();
        const actions: GridActionRegistry<{ id: number }> = new GridActionRegistry(onChange);
        const later: GridAction<{ id: number }> = {
            id: "later",
            label: "Later",
            surfaces: ["toolbar", "contextMenu"],
            priority: 10,
            run: () => undefined,
        };
        const earlier: GridAction<{ id: number }> = {
            id: "earlier",
            label: "Earlier",
            surfaces: ["toolbar"],
            priority: 1,
            run: () => undefined,
        };

        const unregisterLater: () => void = actions.register(later);
        actions.register(earlier);

        expect(actions.getActions("toolbar").map((action) => action.id)).toEqual(["earlier", "later"]);
        expect(actions.getActions("contextMenu").map((action) => action.id)).toEqual(["later"]);
        expect(onChange).toHaveBeenCalledWith("contextMenu", [later]);

        unregisterLater();

        expect(actions.getActions("toolbar").map((action) => action.id)).toEqual(["earlier"]);
        expect(actions.getActions("contextMenu")).toEqual([]);
    });

    it("does not let an old registration remove a replacement with the same ID", () => {
        const actions: GridActionRegistry<{ id: number }> = new GridActionRegistry();
        const original: GridAction<{ id: number }> = {
            id: "export",
            label: "Old export",
            surfaces: ["toolbar"],
            run: () => undefined,
        };
        const replacement: GridAction<{ id: number }> = { ...original, label: "New export" };
        const unregisterOriginal: () => void = actions.register(original);

        actions.register(replacement);
        unregisterOriginal();

        expect(actions.getActions("toolbar")).toEqual([replacement]);
    });
});
