import type { CSSProperties, ReactNode } from "react";
import { createElement, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { GridApi, SlotRenderContext, UIPopupDescriptor } from "@omnigrid/core";

import type { ContentBridge } from "./content.js";
import { contentToReactNode } from "./content.js";
import type { PopupHostProps } from "./types.js";
import { useOmnigridPortalContainer, useOmnigridRootElement } from "./portalContext.js";

const VIEWPORT_MARGIN: number = 8;

export function clampPopupLeft(desiredLeft: number, popupWidth: number, minLeft: number, maxRight: number): number {
    const maxLeft: number = Math.max(minLeft, maxRight - popupWidth);
    return Math.min(Math.max(desiredLeft, minLeft), maxLeft);
}

function anchorStyle(popup: UIPopupDescriptor): CSSProperties {
    const base: CSSProperties = { position: "absolute", zIndex: 1000 };
    const anchor = popup.anchor;
    if (!anchor) return { ...base, left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
    const top: number = anchor.y + (anchor.height ?? 0);
    if (popup.placement === "bottom-end") return { ...base, left: anchor.x + (anchor.width ?? 0), top, transform: "translateX(-100%)" };
    return { ...base, left: anchor.x, top };
}

/**
 * Renders the grid's active `UIPopupDescriptor`. Popup state lives here, so
 * opening or updating a popup never re-renders the grid body. The popup is
 * `position: fixed`, which keeps it out of the grid's layout and scroll flow.
 */
export function PopupHost<T>({ grid, controlRenderers }: PopupHostProps<T>): ReactNode {
    const [popup, setPopup] = useState<UIPopupDescriptor | null>(() => grid.getPopup());
    const elementRef = useRef<HTMLDivElement | null>(null);
    const portalContainer = useOmnigridPortalContainer();

    useEffect(() => {
        setPopup(grid.getPopup());
        return grid.on("popupChange", setPopup);
    }, [grid]);

    const closeOnOutside: boolean = popup?.closeOnOutsideClick ?? true;
    const closeOnEscape: boolean = popup?.closeOnEscape ?? true;
    const isOpen: boolean = popup !== null;

    useEffect(() => {
        if (!isOpen) return undefined;
        const handleScroll = (event: Event): void => {
            const target = event.target;
            if (target instanceof Node && elementRef.current?.contains(target)) return;
            if (
                target instanceof Element &&
                target.closest("[data-omnigrid-filter-trigger], [data-omnigrid-nested-popup]")
            ) {
                return;
            }
            grid.closePopup();
        };
        const handlePointerDown = (event: PointerEvent): void => {
            if (!closeOnOutside) return;
            if (event.target instanceof Element && event.target.closest("[data-omnigrid-filter-trigger]")) return;
            if (event.target instanceof Element && event.target.closest("[data-omnigrid-nested-popup]")) return;
            const element = elementRef.current;
            if (element && event.target instanceof Node && !element.contains(event.target)) grid.closePopup();
        };
        const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
            if (closeOnEscape && event.key === "Escape") grid.closePopup();
        };
        document.addEventListener("scroll", handleScroll, { capture: true, passive: true });
        window.addEventListener("scroll", handleScroll, { passive: true });
        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("scroll", handleScroll, true);
            window.removeEventListener("scroll", handleScroll);
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [grid, isOpen, closeOnOutside, closeOnEscape]);

    const rootElement = useOmnigridRootElement();
    useLayoutEffect(() => {
        const element = elementRef.current;
        if (!element || !popup?.anchor) return;

        const rect: DOMRect = element.getBoundingClientRect();
        const anchorLeft: number = popup.anchor.x;
        const anchorTop: number = popup.anchor.y;
        const anchorWidth: number = popup.anchor.width ?? 0;
        const anchorHeight: number = popup.anchor.height ?? 0;

        // Границы грида (или окна, если корневой элемент ещё не измерен).
        const rootRect: DOMRect | null = rootElement ? rootElement.getBoundingClientRect() : null;
        const minLeft: number = rootRect ? rootRect.left + VIEWPORT_MARGIN : VIEWPORT_MARGIN;
        const maxRight: number = rootRect ? rootRect.right - VIEWPORT_MARGIN : window.innerWidth - VIEWPORT_MARGIN;
        const availableWidth: number = Math.max(0, maxRight - minLeft);
        element.style.maxWidth = `${availableWidth}px`;
        element.style.minWidth = `${Math.min(200, availableWidth)}px`;

        // Показываем левым верхним углом под триггером. Если не влазит по ширине
        // и выходит за правую границу грида — прижимаем к правому краю триггера
        // (bottom-end), чтобы диалог не заезжал за пределы.
        const defaultLeft: number = anchorLeft;
        const rightAlignedLeft: number = anchorLeft + anchorWidth - rect.width;
        const desiredLeft: number =
            defaultLeft + rect.width > maxRight || defaultLeft < minLeft ? rightAlignedLeft : defaultLeft;

        // top: под триггером (нижний край триггера = верх диалога).
        const top: number = anchorTop + anchorHeight;

        const left: number = clampPopupLeft(desiredLeft, rect.width, minLeft, maxRight);
        element.style.transform = "none";
        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
    }, [popup, rootElement]);

    if (!popup) return null;
    const bridge: ContentBridge<T> = {
        registry: {},
        context: (): SlotRenderContext<T> => ({ api: grid, state: grid.getState() }),
        controlRenderers,
    };
    const popupElement = createElement(
        "div",
        {
            key: popup.id,
            ref: elementRef,
            role: "dialog",
            "aria-label": popup.title ?? popup.id,
            className: ["omnigrid-popup", popup.className].filter(Boolean).join(" "),
            style: anchorStyle(popup),
        },
        popup.title ? createElement("div", { className: "omnigrid-popup-title" }, popup.title) : null,
        popup.controls.map((control) => contentToReactNode(control, bridge)),
    );
    if (!portalContainer) return popupElement;
    return createPortal(popupElement, portalContainer);
}
