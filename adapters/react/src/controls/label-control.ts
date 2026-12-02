import type { ReactNode } from "react";
import { createElement } from "react";

import type { UITextBlockControl } from "@omnigrid/core";

export function LabelControl({ descriptor, resolveIcon }: { descriptor: UITextBlockControl; resolveIcon?: (name: string) => ReactNode }): ReactNode {
    return createElement(
        "div",
        { className: ["omnigrid-control-label", descriptor.className].filter(Boolean).join(" ") },
        descriptor.icon && resolveIcon ? resolveIcon(descriptor.icon) : null,
        descriptor.text,
    );
}