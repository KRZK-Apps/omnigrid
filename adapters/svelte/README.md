[![Powered by OmniGrid](https://img.shields.io/badge/Powered%20by-OmniGrid-10b981)](https://omnigrid.cc)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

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

    interface Row {
        id: string;
        name: string;
    }
</script>

<OmniGrid
    columns={[{ id: "name", field: "name", header: "Name", width: 220 }]}
    data={[{ id: "1", name: "Ada" }]}
    getRowId={(row) => row.id}
    height={400}
    borderRadius={8}
    style={{ backgroundColor: "white" }}
/>
```

## Documentation & Links

- **Grid Options & Docs:** https://omnigrid.cc/docs/grid-options
- **Source:** https://github.com/KRZK-Apps/omnigrid/tree/main/adapters/svelte
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

MIT © KRZK Apps
