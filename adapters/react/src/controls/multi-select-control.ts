import type { ChangeEvent, MouseEvent, ReactNode } from "react";
import { createElement, useEffect, useMemo, useRef, useState } from "react";

import type { UIMultiSelectControl } from "@omnigrid/core";

/**
 * Searchable checklist / set filter control. Renders a search input above a
 * list of checkbox items with "Select all" support.
 *
 * Scales via CSS variables: `--omnigrid-scale`, `--omnigrid-control-size`.
 */
export function MultiSelectControl({ descriptor, resolveIcon }: { descriptor: UIMultiSelectControl; resolveIcon?: (name: string) => ReactNode }): ReactNode {
    const [searchTerm, setSearchTerm] = useState<string>("");

    const filteredOptions = useMemo(() => {
        if (!searchTerm.trim()) return descriptor.options;
        const term = searchTerm.toLowerCase();
        return descriptor.options.filter(
            (opt) => opt.label.toLowerCase().includes(term) || opt.value.toLowerCase().includes(term),
        );
    }, [descriptor.options, searchTerm]);

    const allChecked = useMemo(
        () => descriptor.options.length > 0 && descriptor.options.every((opt) => opt.checked),
        [descriptor.options],
    );

    const someChecked = useMemo(
        () => descriptor.options.length > 0 && !allChecked && descriptor.options.some((opt) => opt.checked),
        [descriptor.options, allChecked],
    );

    const selectAllRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        if (selectAllRef.current) {
            selectAllRef.current.indeterminate = someChecked;
        }
    }, [someChecked]);

    const toggleAll = (checked: boolean): void => {
        if (checked) {
            descriptor.onChange(descriptor.options.map((opt) => opt.value));
        } else {
            descriptor.onChange([]);
        }
    };

    const toggleOption = (val: string, checked: boolean): void => {
        const currentlyChecked = new Set(descriptor.options.filter((opt) => opt.checked).map((opt) => opt.value));
        if (checked) {
            currentlyChecked.add(val);
        } else {
            currentlyChecked.delete(val);
        }
        descriptor.onChange(Array.from(currentlyChecked));
    };

    return createElement(
        "div",
        { className: ["omnigrid-multi-select-container", descriptor.className].filter(Boolean).join(" ") },
        createElement(
            "div",
            { className: "omnigrid-control-input-wrapper" },
            createElement("input", {
                className: "omnigrid-control-input",
                type: "text",
                placeholder: descriptor.searchPlaceholder ?? "Search...",
                value: searchTerm,
                onChange: (e: ChangeEvent<HTMLInputElement>) => setSearchTerm(e.target.value),
                onClick: (e: MouseEvent<HTMLInputElement>) => e.stopPropagation(),
            }),
            searchTerm.length > 0 &&
                createElement(
                    "button",
                    {
                        type: "button",
                        className: "omnigrid-control-clear",
                        "aria-label": "Clear search",
                        onClick: (e: MouseEvent<HTMLButtonElement>) => {
                            e.stopPropagation();
                            setSearchTerm("");
                        },
                    },
                    "×",
                ),
        ),
        createElement(
            "div",
            { className: "omnigrid-multi-select-actions" },
            createElement(
                "label",
                { className: "omnigrid-multi-select-item" },
                createElement("input", {
                    ref: selectAllRef,
                    type: "checkbox",
                    className: "omnigrid-checkbox",
                    checked: allChecked,
                    onChange: (e: ChangeEvent<HTMLInputElement>) => toggleAll(e.target.checked),
                }),
                createElement("span", { className: "omnigrid-multi-select-label" }, "(Select all)"),
            ),
        ),
        createElement(
            "div",
            { className: "omnigrid-multi-select-list" },
            filteredOptions.map((option) =>
                createElement(
                    "label",
                    { key: option.value, className: "omnigrid-multi-select-item" },
                    createElement("input", {
                        type: "checkbox",
                        className: "omnigrid-checkbox",
                        checked: option.checked,
                        onChange: (e: ChangeEvent<HTMLInputElement>) => toggleOption(option.value, e.target.checked),
                    }),
                    createElement("span", { className: "omnigrid-multi-select-label" }, option.label),
                ),
            ),
        ),
    );
}
