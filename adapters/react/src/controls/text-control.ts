import type { ChangeEvent, KeyboardEvent, ReactNode } from "react";
import { createElement } from "react";

import type { UIInputControl } from "@omnigrid/core";

/**
 * Text / number input. Controlled: value comes from the descriptor.
 */
export function TextControl({ descriptor, resolveIcon }: { descriptor: UIInputControl; resolveIcon?: (name: string) => ReactNode }): ReactNode {
    const inputType: string = descriptor.type === "number" ? "number" : "text";

    const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
        descriptor.onChange(event.target.value);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
        if (event.key === "Enter") descriptor.onEnter?.();
    };

    return createElement("div", { className: "omnigrid-control-input-wrapper" }, [
        createElement("input", {
            key: "input",
            id: descriptor.id,
            className: ["omnigrid-control-input", descriptor.className].filter(Boolean).join(" "),
            type: inputType,
            value: descriptor.value,
            placeholder: descriptor.placeholder,
            disabled: descriptor.disabled,
            "aria-invalid": descriptor.ariaInvalid || undefined,
            style: descriptor.width ? { width: descriptor.width } : undefined,
            "aria-label": descriptor.ariaLabel ?? descriptor.label ?? descriptor.placeholder,
            tabIndex: descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ? -1 : undefined,
            autoFocus: descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ?? false,
            onChange: handleChange,
            onKeyDown: handleKeyDown,
        }),
    ]);
}