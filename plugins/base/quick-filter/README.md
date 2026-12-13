[![Powered by OmniGrid](https://img.shields.io/badge/Powered%20by-OmniGrid-10b981)](https://omnigrid.cc)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

# @omnigrid/quick-filter-plugin

Headless quick filter plugin for OmniGrid. Mounts a search input into the top or bottom slot of the grid and filters rows across all searchable columns.

## Features

- **Multi-term search**: Splits query strings by commas (e.g. `"Alice, Engineer"`) for case-insensitive matching across columns.
- **Searchable opt-out**: Columns with `searchable: false` are completely excluded.
- **Computed cell support**: Automatically evaluates `valueGetter` when present.
- **Debounced input**: Configurable debounce interval (default 150ms).
- **Slot placement**: Mounts into `"top"`, `"bottom"` (`"down"`), `"bodyTop"`, or `"bodyBottom"`.

## Installation

```bash
npm install @omnigrid/quick-filter-plugin
```

## Usage

```typescript
import { Grid } from "@omnigrid/core";
import { QuickFilterPlugin } from "@omnigrid/quick-filter-plugin";

const plugin = new QuickFilterPlugin({
    slot: "top",
    debounceMs: 150,
    placeholder: "Quick filter...",
});

const grid = new Grid({
    columns: [
        { id: "name", field: "name", header: "Name" },
        { id: "secret", field: "secret", header: "Secret", searchable: false },
    ],
    data,
    plugins: [plugin],
});
```

## Links

- **Demo:** https://omnigrid.cc/demo/react/plugins/base/filtering/quick-filter
- **Source:** https://github.com/KRZK-Apps/omnigrid/tree/main/plugins/base/quick-filter
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

MIT © KRZK Apps
