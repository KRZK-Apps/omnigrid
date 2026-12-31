[![Powered by OmniGrid](https://img.shields.io/badge/Powered%20by-OmniGrid-10b981)](https://omnigrid.cc)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

# @omnigrid/core

Framework-agnostic headless core for **OmniGrid** — a high-performance, extensible data grid written in strict TypeScript with zero runtime dependencies.

It has **no DOM and no UI framework imports**. The core manages state, data pipelines, 2D
virtualization, slots, and plugins, while UI adapters handle rendering. `@omnigrid/react` is
available; the Svelte 5 adapter is under development.

## Key benefits

- **Zero runtime dependencies:** pure TypeScript with no extra packages in production.
- **High performance at scale:** 2D row and column virtualization, ephemeral scroll coordinates, and a data pipeline designed for large datasets.
- **Framework-agnostic & extensible:** headless core with a plugin API, slot system, and separate UI adapters.

## Architecture

- **`Grid` / `GridApi`:** public entry point and contract used by adapters and plugins.
- **State & Pipeline:** reactive state store paired with sequential data transforms (`raw → processed → virtualized`).
- **2D Virtualization & Slots:** calculates visible rows, columns, and offsets while exposing slot mounts and header extensions for plugins.
- **Extended row models:** grouped-row processors add structural rows before virtualization, while pinned-row providers supply viewport-relative rows without changing the scrollable row range.

## Quick start

```ts
import { type ColumnDef, Grid } from "@omnigrid/core";

interface Row {
    id: string;
    name: string;
}

const columns: ColumnDef<Row>[] = [{ id: "name", field: "name", header: "Name", width: 220 }];

const grid = new Grid<Row>({
    data: [{ id: "1", name: "Ada" }],
    columns,
    getRowId: (row) => row.id,
    editable: true,
});

grid.on("cellEditCommit", ({ row, columnId, newValue }) => {
    if (columnId === "name") {
        grid.applyTransaction({ update: [{ ...row, name: String(newValue) }] });
    }
});
```

Cell editing is read-only by default. Set `editable` on the grid or a column; a column rule takes
precedence over the grid fallback. Then call
`startEdit(rowId, columnId)` or use the adapter's double-click / Enter / F2 triggers. The core
tracks an uncommitted draft, validates it on commit, and emits `cellEditCommit`; it never mutates
the host's data. Enter or leaving the editor commits the draft; Escape cancels it. Space toggles a
checkbox editor, and date editors provide Clear and Today actions in the calendar. Columns backed
only by `valueGetter` remain read-only.
Adapters provide shared text, number, date, checkbox, and select controls; `column.editor` can choose
one explicitly. Configure a select editor with `editor: { type: "select", options: [...] }`.
Adapters render these controls through the same control-renderer path used by filters, and can
override a control kind with their `controlRenderers` option. Synchronous `parseValue` and
`validateValue` hooks run before the commit event.

For UI rendering, use `@omnigrid/react` or `@omnigrid/svelte`.

## Documentation & Links

- **Grid Options & Docs:** https://omnigrid.cc/docs/grid-options
- **Interactive Demo:** https://omnigrid.cc/demo/react/quick-start
- **Source:** https://github.com/KRZK-Apps/omnigrid/tree/main/core
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

MIT © KRZK Apps
