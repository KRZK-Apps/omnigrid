import { describe, expect, it } from "vitest";

import { hasBoundedFillParentHeight } from "./fillHeight.js";
import { hasBoundedFlexHeight } from "./fillHeight.js";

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

describe("hasBoundedFlexHeight", () => {
    it("accepts a growing child in a bounded column flex container", () => {
        expect(hasBoundedFlexHeight(1, "flex", "column", true, 0, "auto", "normal")).toBe(true);
    });

    it("accepts a growing child when the column flex container has a minimum height", () => {
        expect(hasBoundedFlexHeight(1, "flex", "column", false, 240, "auto", "normal")).toBe(true);
    });

    it("rejects flex growth when the container height is content-driven", () => {
        expect(hasBoundedFlexHeight(1, "flex", "column", false, 0, "auto", "normal")).toBe(false);
    });

    it("rejects flex growth on the horizontal main axis", () => {
        expect(hasBoundedFlexHeight(1, "flex", "row", true, 0, "flex-start", "stretch")).toBe(false);
    });

    it("accepts a stretched child in a bounded horizontal flex container", () => {
        expect(hasBoundedFlexHeight(1, "flex", "row", true, 0, "auto", "stretch")).toBe(true);
    });

    it("rejects a child that opts out of cross-axis stretching", () => {
        expect(hasBoundedFlexHeight(1, "flex", "row", true, 0, "flex-start", "stretch")).toBe(false);
    });
});
