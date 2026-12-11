# @omnigrid/svelte

Svelte 5 adapter for the headless `@omnigrid/core`.

> **Status: in progress.** The package includes a virtualized renderer, Svelte 5 core-state bridge,
> grouping, overlays, pinned columns, and core slot rendering. It is not yet feature-equivalent to
> `@omnigrid/react`.

## Render a grid

```svelte
<script lang="ts">
    import { OmniGrid } from "@omnigrid/svelte";
    import type { SvelteGridOptions } from "@omnigrid/svelte";

    interface Row {
        id: string;
        name: string;
    }

    const options: SvelteGridOptions<Row> = {
        columns: [{ id: "name", field: "name", header: "Name", width: 220 }],
        data: [{ id: "1", name: "Ada" }],
        getRowId: (row) => row.id,
    };
</script>

<OmniGrid {options} height={400} />
```

The component delegates row and column geometry to core and renders rows through reusable DOM
pools. It supports the core data pipeline, scalar and DOM `Node` output, Svelte snippets for cells,
leaf headers, and grouped headers, basic row/cell presentation, horizontal scrolling, pinned
columns, sorting header clicks, and accessible table/row/cell roles. Pinned left, center, and right
columns render in independent panes, so horizontal scrolling does not recycle pinned cells. With
the grouping plugin active, group rows include expand/collapse controls, aggregated values,
single/per-level group columns, and optional Svelte-native group-row renderers. Built-in loading,
empty, no-match, and error overlays follow the core scope and scroll-lock settings; custom Svelte
overlay renderers can be registered by overlay type or renderer key. Overlay callbacks accept the
core props-based or legacy `(payload, state)` signature and may return a snippet; compose Svelte
components inside a snippet rather than passing a component constructor. Core slots are rendered at
the top, bottom, left, right, and over the body. They accept text, numbers, DOM nodes, HTML
fragments, declarative DOM nodes, and core UI-control descriptors. Register Svelte-native renderers
in `slotComponents` for headless component descriptors; those renderers may return a Svelte snippet.
Truncated cell and header content shows a viewport-positioned tooltip, with grid-level or
per-column Svelte renderers and class overrides. Popups opened through `grid.openPopup()` render
their core UI-control descriptors, support custom `controlRenderers`, and close on outside click,
Escape, or page/grid scrolling by default.

The `options` prop creates the initial core instance. When the parent replaces option references,
the component synchronizes data, columns, plugins, filters, metrics, and explicit loading state to
that same grid. Use `onGridReady` to retain the core instance for imperative operations such as
`applyTransaction` or `scrollTo`.

## Svelte-native renderers

Cell, leaf-header, group-header, group-row, and tooltip renderers may return scalar/DOM content or a
Svelte 5 snippet. Each snippet receives the params for its renderer callback; tooltip snippets
receive `{ text, context }`. Use regular Svelte components inside snippets for richer UI:

```svelte
<script lang="ts">
    import type { CellRenderParams } from "@omnigrid/svelte";

    interface Row {
        id: string;
        name: string;
    }
</script>

{#snippet nameCell(params: CellRenderParams<Row>)}
    <strong>{params.data.name}</strong>
{/snippet}
```

Return that snippet from `cellRenderer`, for example `cellRenderer: (_params) => nameCell`. The
adapter keeps a snippet mounted while its pooled cell is rebound and updates its params without
deep-proxying row data. Group-row snippets can be supplied through the grouping API's
`groupRowRenderer` configuration. A Svelte component should be composed inside a snippet rather than
returned as a component constructor.

## Slots

Plugins can mount framework-agnostic content through the core slot API. Import `Grid` and use this
callback for `onGridReady`:

```ts
import type { Grid } from "@omnigrid/core";

function mountResultsSlot(grid: Grid<Row>): void {
    grid.slots.mount(
        "top",
        {
            type: "node",
            tag: "strong",
            children: ["Results"],
        },
        { position: "start" },
    );
}
```

Use `slotComponents` to map a `SlotComponentContent.kind` to a Svelte renderer. A renderer receives
`(payload, context)` and may return a Svelte 5 snippet; the snippet receives
`{ payload, context }`. Compose Svelte components inside snippets rather than returning component
constructors. Snippets returned by these renderers are supported as the slot mount's top-level
content; nested snippets inside declarative DOM-node children are not materialized. Slot updates
reconcile through the core state bridge, and focus is restored for controls with a stable
`data-omnigrid-control-id`.

## Popup controls

Open a core popup from the grid API, typically in response to a control or plugin action. Its
`controls` are materialized from the same headless descriptors used by slots. Supply
`options.controlRenderers` to override a built-in control kind; a renderer receives
`{ descriptor, resolveIcon }` and may return a DOM node, scalar content, or a Svelte snippet that
receives those same params. When a filter-menu plugin is active, filterable column headers expose
the filter trigger and route its request to the plugin's popup.
Built-in date controls render a calendar popup and honor `locale.months` and
`locale.weekdaysShort`; searchable multi-select controls include option search and select-all.

## Current limitations

- Variable-height rows are measured and batched by the row pool; grouped mode does not currently
  expose variable-height row geometry through core.
- This adapter has not yet been browser-benchmarked at one million rows. The React grid has been
  manually verified at that scale; Svelte still needs its own browser validation.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for implementation invariants and the parity checklist.

`useGrid` can also be used directly to connect a Svelte component to core state. Scroll-only
viewport changes do not notify core store subscribers and do not update its reactive snapshot.

## Development

```sh
npm run check
npm test
npm run build
```

## License

MIT © KRZK Apps
