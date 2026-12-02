import type { ChangeEvent, ReactNode } from "react";
import { createElement } from "react";

import type { UIRadioControl } from "@omnigrid/core";

/**
 * Radio button group. Renders a set of mutually exclusive radio inputs labelled
 * by their `label`. Options are laid out in `direction` (row by default) with a
 * gap between items and a smaller gap between the circle and its label.
 * Scales via CSS variables: `--omnigrid-scale`, `--omnigrid-control-size`.
 */
export function RadioControl({ descriptor }: { descriptor: UIRadioControl }): ReactNode {
    const controlName: string = descriptor.id;
    const direction: "row" | "column" = descriptor.direction ?? "row";
    const accessibleLabel: string | undefined = descriptor.ariaLabel;

    return createElement(
        "div",
        {
            className: [
                "omnigrid-control-radio-group",
                `omnigrid-control-radio-group-${direction}`,
                descriptor.className,
            ]
                .filter(Boolean)
                .join(" "),
            role: "radiogroup",
            "aria-label": accessibleLabel,
            style: {
                display: "flex",
                flexDirection: direction,
                gap: "calc(8px * var(--omnigrid-scale, 1))",
            },
        },
        descriptor.options.map((option) => {
            const checked: boolean = option.value === descriptor.value;
            const inputId: string = `${controlName}-${option.value}`;
            const input: ReactNode = createElement("input", {
                id: inputId,
                type: "radio",
                name: controlName,
                className: "omnigrid-control-radio",
                checked: checked,
                disabled: descriptor.disabled,
                "aria-label": option.label,
                onChange: (event: ChangeEvent<HTMLInputElement>) => descriptor.onChange(option.value),
            });

            const labelText: ReactNode = createElement("span", { className: "omnigrid-control-radio-label" }, option.label);

            return createElement(
                "label",
                {
                    key: option.value,
                    htmlFor: inputId,
                    className: [
                        "omnigrid-control-radio-wrapper",
                        checked ? "omnigrid-control-radio-wrapper-checked" : null,
                        descriptor.disabled ? "omnigrid-control-radio-wrapper-disabled" : null,
                    ]
                        .filter(Boolean)
                        .join(" "),
                },
                createElement(
                    "span",
                    { className: "omnigrid-control-radio-item", style: { display: "inline-flex", alignItems: "center", gap: "calc(4px * var(--omnigrid-scale, 1))" } },
                    input,
                    labelText,
                ),
            );
        }),
    );
}
