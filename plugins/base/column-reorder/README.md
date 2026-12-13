[![Powered by OmniGrid](https://img.shields.io/badge/Powered%20by-OmniGrid-10b981)](https://omnigrid.cc)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

# @omnigrid/column-reorder-plugin

Headless drag-and-drop column reordering for OmniGrid.

Set `movable: true` on leaf columns or groups that can be dragged. Marking a group movable moves its
entire subtree. To enable it for every leaf column, use `defaultColumnDef: { movable: true }`. A drop
positions the dragged column or group before or after the target header. Leaf columns can move between
groups, but cannot move between pinned regions. Dropping after the last leaf in the final group inserts
the dragged column after that group.

Set `lockPosition: "start"` on a column or group to keep its leaf columns at the beginning of the
column order. Drops that would place another column before them are ignored.

```ts
import { ColumnReorderPlugin } from "@omnigrid/column-reorder-plugin";

const grid = new Grid({
    columns: [
        { id: "name", field: "name", header: "Name", movable: true },
        { id: "status", field: "status", header: "Status", movable: true },
    ],
    plugins: [new ColumnReorderPlugin()],
});
```

Use the optional `onChange` callback to persist the updated column definitions. The plugin also
exposes `moveColumn(sourceColumnId, targetColumnId, position)` for programmatic reordering.

## Links

- **Demo:** https://omnigrid.cc/demo/react/plugins/base/column-reorder
- **Source:** https://github.com/KRZK-Apps/omnigrid/tree/main/plugins/base/column-reorder
- **Issues:** https://github.com/KRZK-Apps/omnigrid/issues

## License

MIT © KRZK Apps
