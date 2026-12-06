![NPM License](https://img.shields.io/npm/l/@omnigrid/react)

# @omnigrid/react

React adapter for **OmniGrid** that renders the headless `@omnigrid/core` engine into the DOM.

## Key benefits

- **Virtualized rendering:** 2D scrolling, row pooling, and smooth performance on large datasets[cite: 2].
- **Core + Plugins architecture:** powered by `@omnigrid/core` with support for plugins and theme packages[cite: 2].
- **Bundler-friendly:** works out of the box with React and Next.js (`transpilePackages`)[cite: 2].

## Quick start

```tsx
import { OmniGrid } from "@omnigrid/react";

interface Row {
    id: string;
    name: string;
}

const columns = [{ id: "name", field: "name", header: "Name", width: 220 }];
const data: Row[] = [{ id: "1", name: "Ada" }];

export function ExampleGrid() {
    return (
        <OmniGrid
            columns="{columns}"
            data="{data}"
            height="{400}"
        />
    );
}
```

## Documentation & Links

- **Grid Options & Docs:** https://www.omnigrid.cc/docs/grid-options
- **Interactive Demo:** https://www.omnigrid.cc/demo/react/quick-start
- **Source:** https://github.com/KRZK-Apps/omnigrid/tree/main/adapters/react
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

MIT © KRZK Apps
