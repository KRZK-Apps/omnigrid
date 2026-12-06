import { describe, expect, it } from "vitest";

import { hasBoundedFillParentHeight } from "./fillHeight.js";

describe("hasBoundedFillParentHeight", () => {
    it("does not treat a content-driven computed height as a constraint", () => {
        expect(hasBoundedFillParentHeight(false, "", 0, 900)).toBe(false);
    });

    it("accepts a height defined when the grid mounted", () => {
        expect(hasBoundedFillParentHeight(true, "", 0, 400)).toBe(true);
    });

    it("accepts a height added inline after the grid mounted", () => {
        expect(hasBoundedFillParentHeight(false, "200px", 0, 200)).toBe(true);
    });

    it("stops treating the parent as constrained when its inline height changes to auto", () => {
        expect(hasBoundedFillParentHeight(true, "auto", 0, 900)).toBe(false);
    });

    it("accepts min-height only while the observed content height is bounded by it", () => {
        expect(hasBoundedFillParentHeight(false, "auto", 192, 192)).toBe(true);
        expect(hasBoundedFillParentHeight(false, "auto", 192, 300)).toBe(false);
    });
});
