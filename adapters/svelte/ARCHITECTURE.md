# Svelte 5 Adapter Architecture

## Current milestone

`@omnigrid/svelte` includes the Svelte 5 `useGrid` lifecycle bridge and a virtualized
`OmniGrid.svelte` renderer. The renderer uses the core `DomPool`, reuses cell DOM elements when
pooled rows are rebound, supports scalar/DOM Node content and Svelte 5 snippets for cells, headers,
group rows, overlays, and slot components, and synchronizes native horizontal and vertical
scrollports. It is not yet feature-equivalent to `@omnigrid/react`; remaining work must preserve the
invariants below.

## Core remains the source of truth

- Construct and own one `Grid<T>` per adapter instance.
- Reconcile changed option references into the existing grid; never recreate the instance just
  because parent props changed.
- Delegate data processing, plugins, grouping, sorting, filtering, row/column virtualization, and
  row-pool mapping to `@omnigrid/core`; do not recreate these algorithms in Svelte code.
- Subscribe the Svelte 5 `$state` snapshot only to structural core changes. `scrollTop` and
  `scrollLeft` are ephemeral and must not trigger component-wide state updates.
- Keep core snapshots shallow (`$state.raw`) so large datasets are not recursively proxied.
- Dispose the grid subscription and owned grid when the component lifecycle ends.

## Scroll and DOM rendering invariants

The renderer implements core pool reuse, native scroll synchronization, and separate pinned-left,
center, and pinned-right panes. Remaining work must preserve the tested React adapter behavior:

- Keep the header and body on a shared native horizontal scrollport; keep the vertical scroll
  spacer separate from the header.
- Render rows through core `DomPool` bindings. Reuse row and cell elements, update positions with
  transforms, clear recycled cell content, and eagerly bind the visible range.
- Coalesce ordinary scroll events with `requestAnimationFrame`. Handle viewport-sized jumps and
  entry into fast scrolling synchronously, then update the core viewport and pool without a
  Svelte component render per scroll frame.
- Keep row-height measurement work out of the scroll hot path and batch geometry corrections.
- Preserve horizontal virtualization, pinned columns, group headers, row/cell presentation,
  tooltips, overlays, popup controls, accessibility semantics, slots, and scrolling alignment.

The current renderer supports horizontal scrolling, basic sorting header clicks, nested group
headers, full-height leaf headers for columns outside groups, pinned columns, row-group expansion,
and core loading/empty/error overlays. Each pane has independent header and body pools; group
headers are split at pane boundaries and positioned in pane-local coordinates. Group rows use the
core expansion API, support single/per-level group columns and aggregate values, and accept scalar,
DOM, or Svelte snippet output through `groupRowRenderer`. Overlays honor body/full scope and
horizontal scroll locking; custom overlay renderers use the Svelte-native registry. Core slots are
rendered in the top, bottom, left, right, bodyTop, and bodyBottom positions; the legacy `down`
position is combined with `bottom`. Slot content supports scalar values, DOM nodes, HTML fragments,
declarative nodes, core UI-control descriptors, and registered Svelte renderers. Slot updates reuse
the current grid state bridge and preserve focus for controls carrying a stable control ID.
Truncated cell and header content supports viewport-positioned tooltips with grid-level and
per-column Svelte renderers. Tooltip pointer events are delegated at the grid root, and scrolling
dismisses the tooltip without adding work to the scroll hot path. Core popups render headless control
descriptors through built-ins or Svelte-native `controlRenderers`; popup state is subscribed
directly so it does not rerender the row pool. Filterable headers expose filter-menu triggers when a
plugin registers the capability. Header extensions render in the start, end, or overlay region;
movable leaf/group headers forward the core drag-and-drop events. This supports the resize and
reorder plugins without changing the row pool. The built-in date control renders a separate
locale-aware calendar popup; popup and slot lifecycles dispose its document listeners and portal.
Variable-height rows are measured from the bounded row pool with `ResizeObserver`; initial content
is measured after binding, and height updates are batched per frame. Scroll-anchor corrections are
deferred until scrolling settles. Grouped mode does not currently expose row geometry for dynamic
height measurement through core.

The React implementation to use as the behavioral reference is
[`../react/src/OmniGrid.tsx`](../react/src/OmniGrid.tsx), with row binding details in
[`../react/src/pooledRow.ts`](../react/src/pooledRow.ts) and shared pool behavior in
[`../../core/src/dom-pool.ts`](../../core/src/dom-pool.ts).

## Svelte-native content rendering

Cell, header, group-row, overlay, slot, tooltip, and custom control renderers may return scalar/DOM
content or a Svelte 5 snippet. The adapter mounts a snippet once per pooled cell and updates its
params through a small reactive version token; the row data itself stays outside Svelte's deep
proxy. On row recycling, the snippet instance stays mounted in its detached pooled cell and is
rebound when that row host is reused. Tooltip snippets receive `{ text, context }`; slot component
snippets receive `{ payload, context }`; custom control snippets receive `{ descriptor, resolveIcon }`.
A Svelte component can be composed inside a snippet using regular Svelte markup; return snippets
rather than component constructors.

Standalone Svelte component constructors are not accepted as renderer output. Slot component
snippets are supported when the registered renderer is the slot's top-level content; nested
framework snippets inside declarative DOM-node children are not materialized. Scroll events must
not remount slot content or trigger a component render per frame.

Do not pass React-specific values (`ReactNode`, React roots, or React context) through the Svelte
adapter. Framework-native content must use Svelte-native types and lifecycle behavior; core slot
descriptors remain framework-agnostic.

## Performance and acceptance

Manual validation has confirmed smooth scrolling at **100,000 and 1,000,000 rows** in the existing
React grid. The Svelte adapter must preserve this result. Its current test verifies that the row
pool stays bounded and follows a large jump with 100,000 rows; the Svelte renderer has not yet been
browser-validated at one million rows. The number of rendered row nodes must remain bounded by the
viewport and overscan, not by the total row count.

Before calling the adapter feature-complete:

1. Add browser coverage for a one-million-row dataset, including top/middle/end positions and rapid
   scrollbar jumps.
2. Verify visible row identity and populated content immediately after jumps, while checking the
   row pool remains bounded.
3. Compare Svelte and React with the same browser, data, columns, and device; record actual frame
   times instead of inferring smoothness from DOM counts.
4. Cover fixed and variable row heights, horizontal virtualization, pinned columns, grouped rows,
   complex cell content, and component disposal.

The measured experience depends on renderer complexity, column count, browser, device, and
variable-height behavior. Million-row scrolling is a validated target, not a claim that data
processing or retaining the input dataset has constant cost.

