import type { ChangeEvent, ReactNode } from "react";
import { createElement } from "react";

import type { UICheckboxDescriptor } from "@omnigrid/core";

/**
 * Checkbox control. Scales via CSS variables: `--omnigrid-scale`, `--omnigrid-control-size`.
 */
export function CheckboxControl({ descriptor }: { descriptor: UICheckboxDescriptor }): ReactNode {
    const controlId: string | undefined = descriptor.id;
    const accessibleLabel: string | undefined = descriptor.ariaLabel ?? descriptor.label;

    const input: ReactNode = createElement("input", {
        id: controlId,
        type: "checkbox",
        className: ["omnigrid-control-checkbox", descriptor.className].filter(Boolean).join(" "),
        checked: descriptor.checked,
        disabled: descriptor.disabled,
        "aria-label": accessibleLabel,
        "aria-invalid": descriptor.ariaInvalid || undefined,
        tabIndex: descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ? -1 : undefined,
        autoFocus: descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ?? false,
        onChange: (event: ChangeEvent<HTMLInputElement>) => descriptor.onChange(event.target.checked),
    });

    if (!descriptor.label) {
        return input;
    }

    const labelText: ReactNode = createElement(
        "span",
        { className: "omnigrid-control-checkbox-label" },
        descriptor.label,
    );

    return createElement(
        "label",
        {
            htmlFor: controlId,
            className: [
                "omnigrid-control-checkbox-wrapper",
                descriptor.disabled ? "omnigrid-control-checkbox-wrapper-disabled" : null,
            ]
                .filter(Boolean)
                .join(" "),
        },
        input,
        labelText,
    );
}