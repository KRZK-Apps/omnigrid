# OmniGrid

A high-performance, framework-agnostic **headless data grid** for TypeScript.

The engine (`@omnigrid/core`) owns data, state, geometry, and 2D virtualization and never touches
the DOM. Thin adapters render it into a UI (React available today, Svelte 5 adapter in early
development), and optional behavior ships as plugins. Free **Base** plugins are MIT; commercial
**Pro** plugins are distributed separately.

![OmniGrid](docs/images/omnigrid.png)

## Key capabilities

- **Headless core** — zero runtime dependencies, no DOM, no framework imports, runs in Node.
- **2D virtualization** — only rows/columns intersecting the viewport (plus overscan) are rendered;
  row DOM nodes are reused via a pool and repositioned with `transform: translateY(...)`.
- **Scroll is not state** — scroll-only updates never notify the store, so the UI does not
  re-render on scroll frames.
- **Plugin system** — sorting, selection, and pagination plug into the core data pipeline.
- **Slot architecture** — plugins mount headless widgets into `top | bottom | left | right` using a
  framework-agnostic content protocol (text / HTML / declarative nodes / native components).
- **Theming** — structural CSS (`omnigrid-` prefixed classes) + `--omnigrid-*` CSS variables;
  light and dark color themes.

## Packages in this repository

| Package                                                 | Description                                                                       |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Core**                                                |                                                                                   |
| `@omnigrid/core`                                        | Headless engine: state store, events, data pipeline, virtualization, slots, icons |
| **Adapters**                                            |                                                                                   |
| `@omnigrid/react`                                       | React adapter/renderer (DOM layer)                                                |
| `@omnigrid/svelte`                                      | Early Svelte 5 adapter with initial virtualized grid renderer                     |
| **Plugins**                                             |                                                                                   |
| `@omnigrid/sorting-plugin`                              | Column sorting (single + multi)                                                   |
| `@omnigrid/selection-plugin`                            | Row/cell selection, checkbox column                                               |
| `@omnigrid/pagination-plugin`                           | Client/server pagination, pager in a slot                                         |
| `@omnigrid/resize-plugin`                               | Column resize                                                                     |
| `@omnigrid/column-reorder-plugin`                       | Drag-and-drop column reordering                                                   |
| `@omnigrid/grouping-plugin`                             | Row grouping                                                                      |
| `@omnigrid/quick-filter-plugin`                         | Quick search input mounted into a slot                                            |
| `@omnigrid/column-filter-plugin`                        | Column filter popup menu                                                          |
| `@omnigrid/aggregation-plugin`                          | Aggregation                                                                       |
| `@omnigrid/csv-export-plugin`                           | CSV export with configurable buttons and row scopes                               |
| **Style & themes**                                      |                                                                                   |
| `@omnigrid/style`                                       | Required structural CSS                                                           |
| `@omnigrid/default-theme`                               | Default light/dark colors                                                         |
| `@omnigrid/mint-theme`                                  | Mint light/dark colors                                                            |
| [Theme Builder](https://omnigrid.cc/demo/theme-builder) |                                                                                   |

## Pro plugins

Commercial Pro plugins are distributed from a separate repository under a commercial license. See
[`LICENSE.PRO.md`](LICENSE.PRO.md).

| Package                             | Description                                                      |
| ----------------------------------- | ---------------------------------------------------------------- |
| `@omnigrid/tree-data-plugin`        | Hierarchical tree data for flat parent-child or nested records  |
| `@omnigrid/infinite-scroll-plugin`  | Bidirectional infinite scrolling with a bounded loading window  |
| `@omnigrid/excel-export-plugin`     | Excel XLSX export with configurable buttons and row scopes      |

## Install (React)

```bash
# React grid (pulls in core + style + default theme automatically)
npm install @omnigrid/react
# Optional plugins / themes
npm install @omnigrid/<plugin/theme>
```

## Quick start (React)

```tsx
import { useMemo } from "react";
import { OmniGrid } from "@omnigrid/react";
import { SortingPlugin } from "@omnigrid/sorting-plugin";

const sorting = useMemo(() => new SortingPlugin<Row>(), []); // one instance per grid

<OmniGrid
    columns={columns} // ColumnDef<T>[]
    data={rows} // T[]
    getRowId={(row) => row.id} // stable RowId — recycling, selection
    plugins={[sorting]}
    style={{ height: 480 }} // fixed height ⇒ scrollable virtual viewport
/>;
```

[Quick start React](https://omnigrid.cc/demo/react/quick-start)

[Quick start Svelte](https://omnigrid.cc/demo/svelte/quick-start)

## Documentation

- [`llms.txt`](llms.txt) — concise AI-tooling overview (core concepts, quick starts).
- [`AI_INSTRUCTIONS.md`](AI_INSTRUCTIONS.md) — mandatory editing rules; each package adds its own
  `AI_INSTRUCTIONS.md` (e.g. [`core/AI_INSTRUCTIONS.md`](core/AI_INSTRUCTIONS.md)).
- [`core/README.md`](core/README.md) — core API contracts: `GridApi`, `ColumnDef`, `GridOptions`.
- [`adapters/react/README.md`](adapters/react/README.md) — React adapter details.
- [`adapters/svelte/README.md`](adapters/svelte/README.md) — Svelte 5 adapter status and current API.
- [`adapters/svelte/ARCHITECTURE.md`](adapters/svelte/ARCHITECTURE.md) — Svelte adapter invariants and parity checklist.
- Every package has its own `README.md` (usage, options) and `AI_INSTRUCTIONS.md` (dev rules).
- Architecture documents live in the workspace `doc/` folder.

## Templates

| Template                                                                                         | Description                                                                                   |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| [Next.js Admin Dashboard](https://github.com/KRZK-Apps/omnigrid-template-nextjs-admin-dashboard) | A Next.js admin starter featuring a virtualized user grid, pinned columns, and row actions.   |
| [Svelte Admin Dashboard](https://github.com/KRZK-Apps/omnigrid-template-svelte-admin-dashboard)  | A SvelteKit admin starter featuring a virtualized user grid, pinned columns, and row actions. |

## Links

- **Demo:** https://omnigrid.cc/
- **Source:** https://github.com/KRZK-Apps/omnigrid
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

Base packages (core, react, base plugins, style, themes): **MIT** © KRZK Apps.
Pro plugins (`@omnigrid/infinite-scroll-plugin`, `@omnigrid/tree-data-plugin`): commercial license — see [`LICENSE.PRO.md`](LICENSE.PRO.md).
