[![Powered by OmniGrid](https://img.shields.io/badge/Powered%20by-OmniGrid-10b981)](https://omnigrid.cc)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

# @omnigrid/column-filter-plugin

Headless column-filter popup for OmniGrid. Filtering itself lives in `@omnigrid/core`
(`grid.setFilterModel`, `grid.setColumnFilter`, `grid.clearFilters`); this plugin only
describes a filter menu with framework-agnostic `UIPopupDescriptor`s and opens it via
`grid.openPopup`, so any adapter (React, ...) can render it.

## Usage

```ts
import { Grid } from "@omnigrid/core";
import { ColumnFilterPlugin } from "@omnigrid/column-filter-plugin";

const filtering = new ColumnFilterPlugin<Row>();
const grid = new Grid({ columns, data, plugins: [filtering] });

filtering.openColumnFilter("name");
```

## Links

- **Demo:** https://omnigrid.cc/demo/react/plugins/base/filtering/column-filter
- **Source:** https://github.com/KRZK-Apps/omnigrid/tree/main/plugins/base/column-filter
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

MIT © KRZK Apps
