# @omnigrid/svelte — package instructions

Read the repository-root [`../../AI_INSTRUCTIONS.md`](../../AI_INSTRUCTIONS.md) first.

## Purpose

Build the native Svelte 5 adapter for the headless `@omnigrid/core`. This package is currently an
early foundation; see [`ARCHITECTURE.md`](./ARCHITECTURE.md) for implementation invariants and
remaining parity work.

## Rules

- Keep core as the sole owner of data processing, row/column virtualization, and DOM-pool mapping.
- Use Svelte 5 runes for structural component state only. Never publish scroll coordinates into
  `$state` on every scroll event.
- Implement DOM access and scroll handling in this adapter; do not add framework imports or DOM
  operations to core.
- Preserve the React adapter's observable behavior while using Svelte-native content types and
  lifecycle management.
- Add focused Svelte 5 tests for every public API and browser tests for scroll behavior.

## Commands

- `npm run check` — Svelte and TypeScript diagnostics.
- `npm test` — Vitest package tests.
- `npm run build` — build core/style/theme prerequisites and package output.
