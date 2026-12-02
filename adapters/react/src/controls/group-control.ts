import type { ReactNode } from "react";
import { createElement } from "react";

import type { UIGroupControl } from "@omnigrid/core";
import { renderControl } from "../controls.js";

export function GroupControl({ descriptor, resolveIcon, controlRenderers }: { descriptor: UIGroupControl; resolveIcon?: (name: string) => ReactNode; controlRenderers?: any }): ReactNode {
    return createElement(
        "div",
        {
            className: ["omnigrid-control", "omnigrid-control-group", descriptor.direction === "row" ? "omnigrid-control-group-row" : null, descriptor.className].filter(Boolean).join(" "),
            style: {
                display: "flex",
                flexDirection: descriptor.direction ?? "row",
                gap: descriptor.gap ?? "var(--omnigrid-control-gap, 8px)",
                alignItems: descriptor.direction === "column" ? "flex-start" : "center",
            },
        },
        descriptor.children.map((child) => renderControl(child, resolveIcon, controlRenderers)),
    );
}