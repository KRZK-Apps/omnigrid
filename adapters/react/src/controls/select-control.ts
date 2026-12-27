import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { UISelectControl } from "@omnigrid/core";

import { useOmnigridPortalContainer } from "../portalContext.js";

/**
 * Custom-styled, keyboard-navigable drop-down select. Replaces the native
 * `<select>` so the control looks identical in light and dark themes and can
 * be fully styled through CSS variables (`--omnigrid-scale`, etc.).
 *
 * The portaled listbox is anchored to the trigger button and repositioned
 * while any ancestor scrolls.
 */
export function SelectControl({
    descriptor,
    resolveIcon,
}: {
    descriptor: UISelectControl;
    resolveIcon?: (name: string) => ReactNode;
}): ReactNode {
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
    const [anchorRect, setAnchorRect] = useState<{ x: number; y: number; width: number } | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const listboxRef = useRef<HTMLDivElement | null>(null);
    const portalContainer = useOmnigridPortalContainer();

    const selectedIndex: number = useMemo(
        (): number => descriptor.options.findIndex((option) => option.value === descriptor.value),
        [descriptor.options, descriptor.value],
    );

    const listboxId: string = `${descriptor.id}-listbox`;

    useEffect(() => {
        if (!isOpen) {
            setFocusedIndex(null);
            setAnchorRect(null);
            return;
        }
        const rect: DOMRect | null = buttonRef.current ? buttonRef.current.getBoundingClientRect() : null;
        if (rect) {
            setAnchorRect({ x: rect.left, y: rect.bottom, width: rect.width });
        }
        setFocusedIndex(selectedIndex === -1 ? 0 : selectedIndex);
    }, [isOpen, selectedIndex]);

    useEffect(() => {
        if (!isOpen || focusedIndex === null) return;
        listboxRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[focusedIndex]?.focus();
    }, [isOpen, focusedIndex]);

    const close: () => void = useCallback((): void => {
        setIsOpen(false);
        setFocusedIndex(null);
        setAnchorRect(null);
        buttonRef.current?.focus();
    }, []);

    const selectOption: (index: number) => void = useCallback(
        (index: number): void => {
            const option: UISelectControl["options"][number] | undefined = descriptor.options[index];
            if (!option || option.disabled) return;
            descriptor.onChange(option.value);
            close();
        },
        [descriptor, close],
    );

    const moveFocus: (delta: number) => void = useCallback(
        (delta: number): void => {
            if (focusedIndex === null) {
                setFocusedIndex(0);
                return;
            }
            const length: number = descriptor.options.length;
            let next: number = focusedIndex + delta;
            while (next >= 0 && next < length && descriptor.options[next]?.disabled) {
                next += delta;
            }
            if (next >= 0 && next < length) setFocusedIndex(next);
        },
        [descriptor.options, focusedIndex],
    );

    const handleButtonKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void = useCallback(
        (event: KeyboardEvent<HTMLButtonElement>): void => {
            if (event.key === "Enter" && descriptor.onEnter) {
                event.preventDefault();
                descriptor.onEnter();
                return;
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setIsOpen(true);
            }
        },
        [],
    );

    const handleListboxKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void = useCallback(
        (event: KeyboardEvent<HTMLDivElement>): void => {
            switch (event.key) {
                case "ArrowDown":
                    event.preventDefault();
                    moveFocus(1);
                    break;
                case "ArrowUp":
                    event.preventDefault();
                    moveFocus(-1);
                    break;
                case "Home":
                    event.preventDefault();
                    setFocusedIndex(0);
                    break;
                case "End":
                    event.preventDefault();
                    setFocusedIndex(descriptor.options.length - 1);
                    break;
                case "Enter":
                case " ":
                    event.preventDefault();
                    if (focusedIndex !== null) selectOption(focusedIndex);
                    break;
                case "Escape":
                    event.preventDefault();
                    close();
                    break;
            }
        },
        [descriptor.options.length, focusedIndex, moveFocus, selectOption, close],
    );

    useEffect(() => {
        if (!isOpen) return;
        const handlePointerDown = (event: MouseEvent): void => {
            const target: Node | null = event.target as Node | null;
            if (
                buttonRef.current &&
                !buttonRef.current.contains(target) &&
                listboxRef.current &&
                !listboxRef.current.contains(target)
            ) {
                close();
            }
        };
        document.addEventListener("mousedown", handlePointerDown);
        return (): void => {
            document.removeEventListener("mousedown", handlePointerDown);
        };
    }, [isOpen, close]);

    // Keep the portaled listbox anchored to the trigger while anything scrolls.
    useEffect(() => {
        if (!isOpen || !anchorRect) return;
        const reposition = (): void => {
            const rect: DOMRect | null = buttonRef.current ? buttonRef.current.getBoundingClientRect() : null;
            if (rect) setAnchorRect({ x: rect.left, y: rect.bottom, width: rect.width });
        };
        const targets: EventTarget[] = [window];
        let node: HTMLElement | null = buttonRef.current;
        while (node && node !== document.body) {
            const style: CSSStyleDeclaration = window.getComputedStyle(node);
            if (
                style.overflowY === "auto" ||
                style.overflowY === "scroll" ||
                style.overflow === "auto" ||
                style.overflow === "scroll"
            ) {
                targets.push(node);
            }
            node = node.parentElement;
        }
        targets.forEach((target: EventTarget): void => {
            target.addEventListener("scroll", reposition, { passive: true });
        });
        window.addEventListener("resize", reposition);
        return (): void => {
            targets.forEach((target: EventTarget): void => {
                target.removeEventListener("scroll", reposition);
            });
            window.removeEventListener("resize", reposition);
        };
    }, [isOpen, anchorRect]);

    const currentOption: UISelectControl["options"][number] | undefined =
        descriptor.options[selectedIndex === -1 ? 0 : selectedIndex];
    const label: string = currentOption ? currentOption.label : descriptor.value;

    const listbox: ReactNode | null =
        anchorRect &&
        isOpen &&
        createPortal(
            createElement(
                "div",
                {
                    ref: listboxRef,
                    id: listboxId,
                    role: "listbox",
                    "aria-label": descriptor.ariaLabel ?? descriptor.label,
                    "data-omnigrid-filter-trigger": "",
                    className: "omnigrid-select-listbox",
                    onKeyDown: handleListboxKeyDown,
                    onClick: (event): void => {
                        event.stopPropagation();
                    },
                    style: {
                        left: `${anchorRect.x}px`,
                        top: `${anchorRect.y}px`,
                        minWidth: `${anchorRect.width}px`,
                    } as CSSProperties,
                },
                descriptor.options.map((option, index) => {
                    const selected: boolean = option.value === descriptor.value;
                    const focused: boolean = focusedIndex === index;
                    return createElement(
                        "div",
                        {
                            key: option.value,
                            role: "option",
                            "aria-selected": selected,
                            tabIndex: focused ? 0 : -1,
                            "aria-disabled": option.disabled || undefined,
                            className: [
                                "omnigrid-select-option",
                                focused ? "omnigrid-select-option-focused" : null,
                                selected ? "omnigrid-select-option-selected" : null,
                                option.disabled ? "omnigrid-select-option-disabled" : null,
                            ]
                                .filter(Boolean)
                                .join(" "),
                            onClick: (): void => selectOption(index),
                            onKeyDown: (event: KeyboardEvent<HTMLDivElement>): void => handleListboxKeyDown(event),
                        },
                        option.label,
                    );
                }),
            ),
            portalContainer ?? document.body,
        );

    return createElement(
        "div",
        { className: "omnigrid-select-wrapper" },
        createElement(
            "button",
            {
                ref: buttonRef,
                type: "button",
                role: "button",
                "aria-haspopup": "listbox",
                "aria-expanded": isOpen,
                "aria-controls": listboxId,
                "aria-label": descriptor.ariaLabel ?? descriptor.label,
                "aria-invalid": descriptor.ariaInvalid || undefined,
                className: [
                    "omnigrid-select-button",
                    descriptor.disabled ? "omnigrid-select-button-disabled" : null,
                    descriptor.className,
                ]
                    .filter(Boolean)
                    .join(" "),
                disabled: descriptor.disabled,
                tabIndex: descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ? -1 : undefined,
                autoFocus: descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ?? false,
                onClick: (event): void => {
                    event.stopPropagation();
                    setIsOpen((previous: boolean) => !previous);
                },
                onKeyDown: handleButtonKeyDown,
            },
            createElement("span", { className: "omnigrid-select-value" }, label),
            createElement("span", { className: "omnigrid-select-arrow", "aria-hidden": "true" }, "▼"),
        ),
        listbox,
    );
}
