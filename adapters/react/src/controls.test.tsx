import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Grid } from "@omnigrid/core";
import type { ColumnDef, UIControlDescriptor } from "@omnigrid/core";

import { contentToReactNode } from "./content";
import { isUIControlDescriptor, renderControl } from "./controls";
import { PopupHost } from "./popup";

describe("renderControl", () => {
    it("marks built-in cell editor controls for autofocus when mounted", () => {
        const editorClassName: string = "omnigrid-cell-editor-control";
        const editors: UIControlDescriptor[] = [
            { id: "text-editor", type: "text", value: "", className: editorClassName, onChange: () => undefined },
            { id: "date-editor", type: "date", value: "", className: editorClassName, onChange: () => undefined },
            {
                id: "select-editor",
                type: "select",
                value: "a",
                options: [{ value: "a", label: "A" }],
                className: editorClassName,
                onChange: () => undefined,
            },
            { id: "checkbox-editor", type: "checkbox", checked: false, className: editorClassName, onChange: () => undefined },
        ];
        const html: string = renderToStaticMarkup(createElement(Fragment, null, editors.map(renderControl)));

        expect(html.match(/autofocus=""/g)).toHaveLength(editors.length);
    });

    it("inherits the cell font size for a date cell editor", () => {
        const editor: UIControlDescriptor = {
            id: "date-editor",
            type: "date",
            value: "2026-01-01",
            className: "omnigrid-cell-editor-control",
            onChange: () => undefined,
        };
        const html: string = renderToStaticMarkup(createElement(Fragment, null, renderControl(editor)));

        expect(html).toContain("font-size:inherit");
    });

    it("renders every control type with native elements", () => {
        const controls: UIControlDescriptor[] = [
            { id: "t", type: "text", label: "Name", value: "abc", placeholder: "Type", onChange: () => undefined },
            { id: "d", type: "date", label: "Date", value: "2026-01-01", onChange: () => undefined },
            { id: "s", type: "select", value: "b", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }], onChange: () => undefined },
            { id: "ms", type: "multi-select", options: [{ value: "x", label: "Item X", checked: true }], onChange: () => undefined },
            { id: "c", type: "checkbox", label: "Match case", checked: true, onChange: () => undefined },
            { id: "b", type: "button", text: "Apply", tooltip: "Apply changes", variant: "primary", onClick: () => undefined },
            { id: "g", type: "group", direction: "row", children: [{ id: "l", type: "label", text: "Hello" }] },
        ];
        const html: string = renderToStaticMarkup(createElement(Fragment, null, controls.map(renderControl)));
        expect(html).toContain('id="t" class="omnigrid-control-input" type="text"');
        expect(html).toContain('id="d" class="omnigrid-control-input" type="text"');
        expect(html).toContain('class="omnigrid-date-picker-button"');
        expect(html).toContain('value="abc"');
        expect(html).toContain('class="omnigrid-select-button"');
        expect(html).toContain('aria-haspopup="listbox"');
        expect(html).toContain('class="omnigrid-select-value">B</span>');
        expect(html).toContain('class="omnigrid-multi-select-container"');
        expect(html).toContain("Item X");
        expect(html).toContain('type="checkbox"');
        expect(html).toContain("omnigrid-control-button-primary");
        expect(html).toContain('title="Apply changes"');
        expect(html).toContain("omnigrid-control-group-row");
        expect(html).toContain("Hello");
    });

    it("is recognised by contentToReactNode", () => {
        const descriptor: UIControlDescriptor = { id: "b", type: "button", text: "Go", onClick: () => undefined };
        expect(isUIControlDescriptor(descriptor)).toBe(true);
        expect(isUIControlDescriptor({ type: "node", tag: "div" })).toBe(false);
        const html: string = renderToStaticMarkup(createElement(Fragment, null, contentToReactNode(descriptor, { registry: {}, context: () => ({}) as never })));
        expect(html).toContain(">Go</button>");
    });

    it("renders the descriptor icon before the control body when a resolver is provided", () => {
        const descriptor: UIControlDescriptor = {
            id: "t",
            type: "group",
            direction: "row",
            gap: "var(--omnigrid-control-gap, 8px)",
            children: [
                { id: "t-icon", type: "icon", name: "filter" },
                { id: "t-field", type: "text", value: "", onChange: () => undefined },
            ],
        };
        const resolveIcon = (name: string): ReturnType<typeof createElement> => createElement("span", { className: `icon-${name}` }, "icon");
        const html: string = renderToStaticMarkup(createElement(Fragment, null, renderControl(descriptor, resolveIcon)));
        expect(html).toContain("icon-filter");
        expect(html.indexOf("icon-filter")).toBeLessThan(html.indexOf("omnigrid-control-input"));
    });

    it("renders button descriptor icons through the resolver", () => {
        const descriptor: UIControlDescriptor = {
            id: "next",
            type: "button",
            icon: "chevron-right",
            variant: "ghost",
            ariaLabel: "Next page",
            onClick: () => undefined,
        };
        const resolveIcon = (name: string): ReturnType<typeof createElement> =>
            createElement("span", { className: `icon-${name}` }, "icon");
        const html: string = renderToStaticMarkup(createElement(Fragment, null, renderControl(descriptor, resolveIcon)));
        expect(html).toContain("icon-chevron-right");
        expect(html).toContain('aria-label="Next page"');
    });

    it("renders the multi-select select-all checkbox checked when all options are selected", () => {
        const descriptor: UIControlDescriptor = {
            id: "ms",
            type: "multi-select",
            options: [
                { value: "a", label: "A", checked: true },
                { value: "b", label: "B", checked: true },
            ],
            onChange: () => undefined,
        };
        const html: string = renderToStaticMarkup(createElement(Fragment, null, renderControl(descriptor)));
        const actionsIndex: number = html.indexOf("omnigrid-multi-select-actions");
        const listIndex: number = html.indexOf("omnigrid-multi-select-list");
        const actionsHtml: string = html.slice(actionsIndex, listIndex);
        expect(actionsHtml).toContain("checked");
    });

    it("renders the multi-select select-all checkbox unchecked when only some options are selected", () => {
        const descriptor: UIControlDescriptor = {
            id: "ms",
            type: "multi-select",
            options: [
                { value: "a", label: "A", checked: true },
                { value: "b", label: "B", checked: false },
            ],
            onChange: () => undefined,
        };
        const html: string = renderToStaticMarkup(createElement(Fragment, null, renderControl(descriptor)));
        const actionsIndex: number = html.indexOf("omnigrid-multi-select-actions");
        const listIndex: number = html.indexOf("omnigrid-multi-select-list");
        const actionsHtml: string = html.slice(actionsIndex, listIndex);
        expect(actionsHtml).not.toContain("checked");
    });
});

describe("PopupHost", () => {
    interface Row {
        id: number;
    }

    const columns: ColumnDef<Row>[] = [{ id: "id", field: "id", header: "ID", width: 60 }];

    it("resolves control icons through the grid icon registry", () => {
        const grid = new Grid<Row>({ columns, data: [{ id: 1 }] });
        grid.openPopup({
            id: "test-popup",
            controls: [{
                id: "f",
                type: "group",
                direction: "row",
                gap: "var(--omnigrid-control-gap, 8px)",
                children: [
                    { id: "f-icon", type: "icon", name: "filter" },
                    { id: "f-field", type: "text", value: "", onChange: () => undefined },
                ],
            }],
        });

        const html: string = renderToStaticMarkup(createElement(PopupHost<Row>, { grid }));
        expect(html).toContain("omnigrid-popup");
        expect(html).toContain('class="omnigrid-icon omnigrid-icon-filter"');
        expect(html.indexOf("omnigrid-icon-filter")).toBeLessThan(html.indexOf("omnigrid-control-input"));
    });
});
