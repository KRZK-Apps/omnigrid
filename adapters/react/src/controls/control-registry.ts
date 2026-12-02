import type { ReactNode } from "react";

import type { UIControlDescriptor } from "@omnigrid/core";

/** Props passed to every control renderer. */
export interface ControlRendererProps {
    /** The declarative control descriptor from core/plugins. */
    descriptor: UIControlDescriptor;
    /** Optional icon name resolver (e.g. "filter" → <span class="icon-filter">). */
    resolveIcon?: (name: string) => ReactNode;
}

/** A control renderer materialises a descriptor into a ReactNode. */
export type ControlRenderer = (props: ControlRendererProps) => ReactNode;

/** Map of control kind → renderer. Users can override any entry via `controlRenderers` prop. */
export interface ControlRenderers {
    text: ControlRenderer;
    number: ControlRenderer;
    date: ControlRenderer;
    select: ControlRenderer;
    "multi-select": ControlRenderer;
    checkbox: ControlRenderer;
    radio: ControlRenderer;
    button: ControlRenderer;
    label: ControlRenderer;
    group: ControlRenderer;
}

/** Merges user-supplied overrides on top of the built-in defaults. */
export function mergeControlRenderers(
    overrides: Partial<ControlRenderers> | undefined,
    defaults: ControlRenderers,
): ControlRenderers {
    return {
        text: overrides?.text ?? defaults.text,
        number: overrides?.number ?? defaults.number,
        date: overrides?.date ?? defaults.date,
        select: overrides?.select ?? defaults.select,
        "multi-select": overrides?.["multi-select"] ?? defaults["multi-select"],
        checkbox: overrides?.checkbox ?? defaults.checkbox,
        radio: overrides?.radio ?? defaults.radio,
        button: overrides?.button ?? defaults.button,
        label: overrides?.label ?? defaults.label,
        group: overrides?.group ?? defaults.group,
    };
}
