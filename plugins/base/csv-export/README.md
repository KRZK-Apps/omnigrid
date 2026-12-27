# @omnigrid/csv-export-plugin

Framework-agnostic grid export plugin. It registers CSV by default and adds no UI unless an export button placement is configured.

```ts
const exporter = new ExportPlugin({
    buttons: {
        all: { slot: "top", position: "end" },
    },
});

const grid = new Grid({
    columns,
    data,
    plugins: [exporter],
});
```

The configured button appears in the requested slot. Configure `all`, `selected`, or both scopes; omitted scopes do not create buttons. The default control is an accessible icon-only button with compact padding. `renderButton` can return adapter-native content for a fully custom UI.

To own the UI entirely, call the plugin methods from your own buttons:

```tsx
<button onClick={() => exporter.downloadExport("csv", "all")}>Export all</button>
<button onClick={() => exporter.downloadExport("csv", "selected")}>Export selected</button>
```

The grid API also exposes `downloadExport`, `serializeCsv`, `getExportFormats`, and `registerExportFormat` while the plugin is active. The action registry receives export actions for integration with other UI plugins such as context menus.

Export-all uses the currently filtered and sorted rows before pagination. Selected-row export includes every selected row, even if it is filtered out, and keeps source-data order. A `SelectionPlugin` must be installed to select rows.

CSV options include a one-character `delimiter` (comma by default), optional quote suppression, UTF-8 BOM, and formula-injection protection. `setDelimiter` changes the separator for subsequent exports. The serializer uses visible data columns that have a `field` or `valueGetter`; it applies `valueFormatter` but does not serialize cell renderers or styles. CSV quoting and embedded quote escaping are enabled by default, and formula-like string values and headers are prefixed by default. Numeric values remain numeric, including negative values. Only suppress quotes when exported values contain no delimiter, quote, or line break.
