# @omnigrid/csv-export-plugin

Framework-agnostic plugin for exporting grid rows as CSV files.

```ts
import { CsvExportPlugin } from "@omnigrid/csv-export-plugin";

const csvExport = new CsvExportPlugin({
    filename: "orders",
    delimiter: ",",
    buttons: {
        all: { slot: "top", position: "end" },
        selected: { slot: "bottom", position: "start" },
    },
});

const grid = new Grid({
    columns,
    data,
    plugins: [csvExport],
});
```

The plugin exports only CSV. Configure `all`, `selected`, or both scopes; no UI is mounted when
`buttons` is omitted. Buttons can use the built-in accessible control or a framework-native
`renderButton` callback. You can also call the plugin directly:

```tsx
<button onClick={() => csvExport.downloadCsv("all")}>Export all to CSV</button>
<button onClick={() => csvExport.downloadCsv("selected")}>Export selected to CSV</button>
```

The grid API exposes `downloadCsv(scope?)` and `serializeCsv(scope?)` while the plugin is active.
Export-all follows active filtering and sorting before pagination. Selected-row export includes every
selected row, even if filtered out, and keeps source-data order. A `SelectionPlugin` must be installed
to select rows.

CSV options include a one-character `delimiter` (comma by default), optional quote suppression,
UTF-8 BOM, and formula-injection protection. `setDelimiter` changes the separator for subsequent
exports. The serializer uses visible data columns that have a `field` or `valueGetter`; it applies
`valueFormatter` but does not serialize cell renderers or styles. CSV quoting and embedded quote
escaping are enabled by default, and formula-like string values and headers are prefixed by default.
