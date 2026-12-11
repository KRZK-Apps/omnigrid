import { Grid } from "@omnigrid/core";
import { flushSync, mount, unmount } from "svelte";
import { describe, expect, it } from "vitest";

import OmniGrid from "../src/OmniGrid.svelte";

interface Row {
  id: number;
  name: string;
}

describe("OmniGrid", () => {
  it("renders a bounded row pool and updates it on a large native scroll jump", async () => {
    const target: HTMLDivElement = document.createElement("div");
    const rows: Row[] = Array.from(
      { length: 100_000 },
      (_value: undefined, index: number) => ({
        id: index,
        name: `Row ${index}`,
      }),
    );
    const originalClientWidth: PropertyDescriptor | undefined =
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const originalClientHeight: PropertyDescriptor | undefined =
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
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

    const exposed: { grid: Grid<Row> | null } = { grid: null };
    const component = mount(OmniGrid<Row>, {
      target,
      props: {
        options: {
          columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
          data: rows,
          getRowId: (row: Row) => row.id,
        },
        onGridReady: (instance: Grid<Row>) => {
          exposed.grid = instance;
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
      expect(target.querySelector('[role="columnheader"]')?.textContent).toBe(
        "Name",
      );
      const initialPoolSize: number = target.querySelectorAll(
        "[data-pool-layer] .omnigrid-row",
      ).length;
      expect(initialPoolSize).toBeGreaterThan(0);
      expect(initialPoolSize).toBeLessThan(100);
      const initialCellsByRow: Map<HTMLElement, Element | null> = new Map(
        Array.from(
          target.querySelectorAll<HTMLElement>(
            "[data-pool-layer] .omnigrid-row",
          ),
        ).map((row): [HTMLElement, Element | null] => [
          row,
          row.querySelector('[role="cell"]'),
        ]),
      );

      const verticalViewport: HTMLElement | null = target.querySelector(
        '[data-vertical-scroll-viewport="true"]',
      );
      if (!verticalViewport)
        throw new Error("Vertical scroll viewport was not rendered");
      verticalViewport.scrollTop = 320_000;
      verticalViewport.dispatchEvent(new Event("scroll"));

      const pooledIndexes: number[] = Array.from(
        target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row"),
      ).map((row) => Number(row.dataset.rowIndex));
      expect(Math.max(...pooledIndexes)).toBeGreaterThan(9_000);
      expect(
        target.querySelectorAll("[data-pool-layer] .omnigrid-row").length,
      ).toBeLessThan(100);
      const activeRows: HTMLElement[] = Array.from(
        target.querySelectorAll<HTMLElement>("[data-pool-layer] .omnigrid-row"),
      ).filter((row) => row.dataset.rowIndex !== undefined);
      expect(activeRows.length).toBeGreaterThan(0);
      const visibleRange = grid.getViewportData().visibleRowRange;
      const visibleRows: HTMLElement[] = activeRows.filter((row) => {
        const rowIndex: number = Number(row.dataset.rowIndex);
        return rowIndex >= visibleRange.start && rowIndex < visibleRange.end;
      });
      expect(visibleRows.length).toBeGreaterThan(0);
      expect(
        visibleRows.every((row) =>
          row.textContent?.includes(`Row ${row.dataset.rowIndex}`),
        ),
      ).toBe(true);
      expect(
        Array.from(initialCellsByRow).some(
          ([row, cell]) =>
            cell !== null && row.querySelector('[role="cell"]') === cell,
        ),
      ).toBe(true);
      expect(grid).toBeInstanceOf(Grid);
      expect(grid.getScrollPosition().scrollTop).toBe(320_000);
    } finally {
      await unmount(component);
      if (originalClientWidth) {
        Object.defineProperty(
          HTMLElement.prototype,
          "clientWidth",
          originalClientWidth,
        );
      } else {
        delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      }
      if (originalClientHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          "clientHeight",
          originalClientHeight,
        );
      } else {
        delete (HTMLElement.prototype as { clientHeight?: number })
          .clientHeight;
      }
    }

    expect(exposed.grid?.isDestroyed()).toBe(true);
  });
});
