![NPM License](https://img.shields.io/npm/l/@omnigrid/svelte)

# @omnigrid/svelte

Svelte 5 adapter for **OmniGrid** that renders the headless `@omnigrid/core` engine into the DOM.

## Key benefits

- **Virtualized rendering:** 2D scrolling, row pooling, and smooth performance on large datasets.
- **Core + Plugins architecture:** powered by `@omnigrid/core` with support for plugins and theme packages.
- **Svelte-native renderers:** cells, headers, overlays, slots, and popups composed with Svelte 5 snippets and components.

## Quick start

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

## Documentation & Links

- **Grid Options & Docs:** https://omnigrid.cc/docs/grid-options
- **Source:** https://github.com/KRZK-Apps/omnigrid/tree/main/adapters/svelte
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

MIT © KRZK Apps
