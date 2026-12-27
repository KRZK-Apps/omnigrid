import type { ReactNode } from "react";
import { createElement } from "react";

import type { UIButtonControl } from "@omnigrid/core";

interface ButtonControlProps {
    descriptor: UIButtonControl;
    resolveIcon?: (name: string) => ReactNode;
}

export function ButtonControl({ descriptor, resolveIcon }: ButtonControlProps): ReactNode {
    const icon: ReactNode = descriptor.icon && resolveIcon ? resolveIcon(descriptor.icon) : null;

    return createElement(
        "button",
        {
            type: "button",
            className: [
                "omnigrid-control-button",
                descriptor.variant === "primary" ? "omnigrid-control-button-primary" : null,
                descriptor.variant === "secondary" ? "omnigrid-control-button-secondary" : null,
                descriptor.variant === "ghost" ? "omnigrid-control-button-ghost" : null,
                descriptor.className,
            ]
                .filter(Boolean)
                .join(" "),
            "aria-label": descriptor.ariaLabel,
            title: descriptor.tooltip,
            disabled: descriptor.disabled,
            onClick: () => descriptor.onClick(),
            style: descriptor.width ? { width: descriptor.width } : undefined,
        },
        icon,
        descriptor.text,
    );
}
