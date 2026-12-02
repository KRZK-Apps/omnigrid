import type { ReactNode } from "react";
import { createElement } from "react";

import type { UISeparatorControl } from "@omnigrid/core";

export function SeparatorControl({ descriptor }: { descriptor: UISeparatorControl }): ReactNode {
    return createElement("div", {
        className: ["omnigrid-control-separator", descriptor.className].filter(Boolean).join(" "),
        style: {
            width: descriptor.orientation === "vertical" ? "1px" : "100%",
            height: descriptor.orientation === "vertical" ? "100%" : "1px",
        },
    });
}
