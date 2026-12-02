import type { ReactNode } from "react";
import { createElement } from "react";

import type { UIControlDescriptor } from "@omnigrid/core";

import { ButtonControl } from "./controls/button-control.js";
import { CheckboxControl } from "./controls/checkbox-control.js";
import type { ControlRenderer, ControlRenderers } from "./controls/control-registry.js";
import { DatePickerControl } from "./controls/date-picker-control.js";
import { GroupControl } from "./controls/group-control.js";
import { IconControl } from "./controls/icon-control.js";
import { LabelControl } from "./controls/label-control.js";
import { MultiSelectControl } from "./controls/multi-select-control.js";
import { RadioControl } from "./controls/radio-control.js";
import { SelectControl } from "./controls/select-control.js";
import { SeparatorControl } from "./controls/separator-control.js";
import { TextControl } from "./controls/text-control.js";
import type { DebouncedInputProps } from "./types.js";

export type { DebouncedInputProps };

const CONTROL_TYPES: ReadonlySet<string> = new Set([
    "text",
    "number",
    "date",
    "select",
    "checkbox",
    "radio",
    "button",
    "label",
    "icon",
    "separator",
    "group",
]);

/** Type guard for core `UIControlDescriptor` objects. */
export function isUIControlDescriptor(value: unknown): value is UIControlDescriptor {
    if (typeof value !== "object" || value === null) return false;
    const candidate = value as { type?: unknown; id?: unknown };
    return typeof candidate.type === "string" && CONTROL_TYPES.has(candidate.type) && typeof candidate.id === "string";
}

/**
 * Renders one framework-agnostic control descriptor with native HTML elements.
 * Descriptor `id`s become React keys, so re-describing a popup updates
 * elements in place instead of remounting them.
 *
 * Built-in control types are atomic: `text`, `number`, `date`, `select`,
 * `multi-select`, `checkbox`, `button`, `label`, `group`. Plugins compose
 * labelled controls by nesting `label` + field controls inside a `group`
 * descriptor with `direction: "row"` (default) and a gap.
 *
 * @param descriptor - Control descriptor to materialise.
 * @param resolveIcon - Optional resolver mapping `descriptor.icon` names to nodes; backed by the grid icon registry.
 * @param controlRenderers - Optional custom renderers keyed by control kind; overrides built-ins.
 */
export function renderControl(
    descriptor: UIControlDescriptor,
    resolveIcon?: (name: string) => ReactNode,
    controlRenderers?: Partial<ControlRenderers>,
): ReactNode {
    const custom: ControlRenderer | undefined = controlRenderers?.[descriptor.type as keyof ControlRenderers];
    if (custom) return custom({ descriptor, resolveIcon });

    switch (descriptor.type) {
        case "text":
        case "number":
            return createElement(TextControl, { key: descriptor.id, descriptor, resolveIcon });
        case "date":
            return createElement(DatePickerControl, { key: descriptor.id, descriptor, resolveIcon });
        case "select":
            return createElement(SelectControl, { key: descriptor.id, descriptor, resolveIcon });
        case "multi-select":
            return createElement(MultiSelectControl, { key: descriptor.id, descriptor, resolveIcon });
        case "checkbox":
            return createElement(CheckboxControl, { key: descriptor.id, descriptor });
        case "radio":
            return createElement(RadioControl, { key: descriptor.id, descriptor });
        case "button":
            return createElement(ButtonControl, { key: descriptor.id, descriptor, resolveIcon });
        case "label":
            return createElement(LabelControl, { key: descriptor.id, descriptor, resolveIcon });
        case "icon":
            return createElement(IconControl, { key: descriptor.id, descriptor, resolveIcon });
        case "separator":
            return createElement(SeparatorControl, { key: descriptor.id, descriptor });
        case "group":
            return createElement(GroupControl, {
                key: descriptor.id,
                descriptor: descriptor as any,
                resolveIcon,
                controlRenderers,
            });
        default:
            return null;
    }
}
