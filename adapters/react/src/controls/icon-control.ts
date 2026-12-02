import type { ReactNode } from "react";
import { createElement } from "react";

import type { UIIconControl } from "@omnigrid/core";

export function IconControl({ descriptor, resolveIcon }: { descriptor: UIIconControl; resolveIcon?: (name: string) => ReactNode }): ReactNode {
    const icon: ReactNode = typeof resolveIcon === "function" ? resolveIcon(descriptor.name) : null;
    return createElement("span", { className: "omnigrid-control-icon", "aria-hidden": "true" }, createElement("span", { className: "omnigrid-icon" }, icon));
}