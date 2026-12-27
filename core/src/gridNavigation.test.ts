import { getGridNavigationTarget } from "./gridNavigation";

describe("getGridNavigationTarget", () => {
    const position = { rowIndex: 2, columnIndex: 1, rowCount: 5, columnCount: 3, pageSize: 2 };

    it("moves by cell and clamps arrow navigation at grid edges", () => {
        expect(getGridNavigationTarget({ ...position, key: "ArrowUp" })).toEqual({ rowIndex: 1, columnIndex: 1 });
        expect(getGridNavigationTarget({ ...position, key: "ArrowRight" })).toEqual({ rowIndex: 2, columnIndex: 2 });
        expect(getGridNavigationTarget({ ...position, rowIndex: 0, key: "ArrowUp" })).toEqual({
            rowIndex: 0,
            columnIndex: 1,
        });
    });

    it("supports Home, End, Ctrl+Home, and Ctrl+End", () => {
        expect(getGridNavigationTarget({ ...position, key: "Home" })).toEqual({ rowIndex: 2, columnIndex: 0 });
        expect(getGridNavigationTarget({ ...position, key: "End" })).toEqual({ rowIndex: 2, columnIndex: 2 });
        expect(getGridNavigationTarget({ ...position, key: "Home", ctrlKey: true })).toEqual({ rowIndex: 0, columnIndex: 0 });
        expect(getGridNavigationTarget({ ...position, key: "End", metaKey: true })).toEqual({ rowIndex: 4, columnIndex: 2 });
    });

    it("moves by viewport pages and wraps forward or backward with Tab", () => {
        expect(getGridNavigationTarget({ ...position, key: "PageDown" })).toEqual({ rowIndex: 4, columnIndex: 1 });
        expect(getGridNavigationTarget({ ...position, key: "PageUp" })).toEqual({ rowIndex: 0, columnIndex: 1 });
        expect(getGridNavigationTarget({ ...position, rowIndex: 4, columnIndex: 2, key: "Tab" })).toEqual({
            rowIndex: 0,
            columnIndex: 0,
        });
        expect(getGridNavigationTarget({ ...position, rowIndex: 0, columnIndex: 0, key: "Tab", shiftKey: true })).toEqual({
            rowIndex: 4,
            columnIndex: 2,
        });
    });

    it("ignores unsupported keys and empty grids", () => {
        expect(getGridNavigationTarget({ ...position, key: "Enter" })).toBeNull();
        expect(getGridNavigationTarget({ ...position, key: "ArrowDown", rowCount: 0 })).toBeNull();
    });
});
