import {
    type ReactNode,
    type RefObject,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { createPortal } from "react-dom";

import { useOmnigridPortalContainer } from "./portalContext.js";
import type { CellTooltipRenderContext, CellTooltipRenderer } from "./reactColumnDef.js";
import type { CellTooltipOptions } from "./types.js";

interface TooltipData {
    text: string;
    anchorRect: DOMRectReadOnly;
    pointer: { clientX: number; clientY: number } | null;
    source: CellTooltipRenderContext["source"];
    columnId?: string;
    placement: CellTooltipRenderContext["placement"];
    renderer?: CellTooltipRenderer;
    className?: string;
}

function isOverflowed(element: HTMLElement): boolean {
    if (element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight) return true;
    if (getComputedStyle(element).textOverflow !== "ellipsis") return false;

    const range: Range = document.createRange();
    range.selectNodeContents(element);
    return isTextOverflowed(range.getBoundingClientRect().width, element.getBoundingClientRect().width);
}

export function isTextOverflowed(textWidth: number, containerWidth: number): boolean {
    return textWidth - containerWidth > 1;
}

interface CellValidationTooltipProps {
    anchorRef: RefObject<HTMLElement | null>;
    message: string;
}

export function CellValidationTooltip({ anchorRef, message }: CellValidationTooltipProps): ReactNode {
    const tooltipRef = useRef<HTMLDivElement>(null);
    const tooltipId: string = useId();
    const portalContainer = useOmnigridPortalContainer();

    useLayoutEffect(() => {
        const tooltip: HTMLDivElement | null = tooltipRef.current;
        if (!tooltip) return;

        let control: HTMLElement | null = null;
        let previousDescription: string | null = null;
        const positionTooltip = (): void => {
            const anchor: HTMLElement | null = anchorRef.current;
            if (!anchor?.isConnected) return;
            const gridRoot: HTMLElement | null = anchor.closest<HTMLElement>(".omnigrid-root");
            if (gridRoot) {
                const theme: CSSStyleDeclaration = getComputedStyle(gridRoot);
                for (let index: number = 0; index < theme.length; index += 1) {
                    const property: string = theme.item(index);
                    if (property.startsWith("--omnigrid-")) {
                        tooltip.style.setProperty(property, theme.getPropertyValue(property));
                    }
                }
            }

            if (!control) {
                control = anchor.querySelector<HTMLElement>(".omnigrid-cell-editor-control");
                previousDescription = control?.getAttribute("aria-describedby") ?? null;
                control?.setAttribute("aria-describedby", tooltipId);
            }

            const anchorRect: DOMRect = anchor.getBoundingClientRect();
            if (anchorRect.width === 0 || anchorRect.height === 0) return;
            const tooltipRect: DOMRect = tooltip.getBoundingClientRect();
            const belowTop: number = anchorRect.bottom + 6;
            const top: number =
                belowTop + tooltipRect.height <= window.innerHeight - 8
                    ? belowTop
                    : Math.max(8, anchorRect.top - tooltipRect.height - 6);
            tooltip.style.left = `${Math.max(8, Math.min(anchorRect.left, window.innerWidth - tooltipRect.width - 8))}px`;
            tooltip.style.top = `${top}px`;
            tooltip.style.visibility = "visible";
        };

        positionTooltip();
        let frameId: number = window.requestAnimationFrame(() => {
            frameId = window.requestAnimationFrame(positionTooltip);
        });
        const anchor: HTMLElement | null = anchorRef.current;
        const observer: ResizeObserver | null = anchor ? new ResizeObserver(positionTooltip) : null;
        if (anchor && observer) observer.observe(anchor);
        document.addEventListener("scroll", positionTooltip, true);
        window.addEventListener("resize", positionTooltip);
        return () => {
            window.cancelAnimationFrame(frameId);
            observer?.disconnect();
            document.removeEventListener("scroll", positionTooltip, true);
            window.removeEventListener("resize", positionTooltip);
            if (previousDescription === null) control?.removeAttribute("aria-describedby");
            else control?.setAttribute("aria-describedby", previousDescription);
        };
    }, [anchorRef, message, tooltipId]);

    const target: HTMLElement | null =
        portalContainer ?? (typeof document === "undefined" ? null : document.body);
    if (!target) return null;
    return createPortal(
        <div
            ref={tooltipRef}
            id={tooltipId}
            className="omnigrid-cell-tooltip"
            role="tooltip"
            style={{ left: 0, top: 0, visibility: "hidden" }}
        >
            {message}
        </div>,
        target,
    );
}

/** Props for the delegated tooltip layer mounted by the grid. */
export interface CellTooltipLayerProps {
    /** Grid root whose cell and header descendants are checked on pointer entry. */
    viewportRef: RefObject<HTMLDivElement | null>;
    /** Optional renderer for the truncated cell or header's full text. */
    renderer?: CellTooltipRenderer;
    /** Additional CSS class applied to the tooltip element. */
    className?: string;
    /** Resolves per-column tooltip overrides for hovered data cells. */
    resolveCellTooltip?: (columnId: string) => CellTooltipOptions | undefined;
}

/** Displays a tooltip only when hovered cell or header content exceeds its visible bounds. */
export function CellTooltipLayer({
    viewportRef,
    renderer,
    className,
    resolveCellTooltip,
}: CellTooltipLayerProps): ReactNode {
    const [tooltip, setTooltip] = useState<TooltipData | null>(null);
    const tooltipRef = useRef<HTMLDivElement>(null);
    const rendererRef = useRef(renderer);
    const classNameRef = useRef(className);
    const resolveCellTooltipRef = useRef(resolveCellTooltip);
    const portalContainer = useOmnigridPortalContainer();
    rendererRef.current = renderer;
    classNameRef.current = className;
    resolveCellTooltipRef.current = resolveCellTooltip;

    useEffect(() => {
        const viewport: HTMLDivElement | null = viewportRef.current;
        if (!viewport) return;

        let activeContainer: HTMLElement | null = null;
        let activeHoverTarget: HTMLElement | null = null;
        const dismiss = (): void => {
            activeContainer = null;
            activeHoverTarget = null;
            setTooltip(null);
        };
        const handlePointerOver = (event: PointerEvent): void => {
            if (!(event.target instanceof Element)) return;
            const cellContainer: HTMLElement | null = event.target.closest<HTMLElement>(
                '[role="gridcell"], [role="columnheader"]',
            );
            if (!cellContainer || !viewport.contains(cellContainer)) {
                dismiss();
                return;
            }
            if (activeContainer === cellContainer) {
                if (!activeHoverTarget?.contains(event.target)) dismiss();
                return;
            }

            const isCell: boolean = cellContainer.getAttribute("role") === "gridcell";
            const content: HTMLElement | null = isCell
                ? cellContainer.querySelector<HTMLElement>(".omnigrid-cell-content")
                : (cellContainer.querySelector<HTMLElement>(".omnigrid-header-label") ?? cellContainer);
            if (!content) {
                dismiss();
                return;
            }
            if (!isCell && !content.contains(event.target)) {
                dismiss();
                return;
            }
            const nestedTruncation: HTMLElement | null = isCell
                ? content.querySelector<HTMLElement>(".omnigrid-cell-truncated")
                : null;
            const overflowTarget: HTMLElement | null =
                nestedTruncation && isOverflowed(nestedTruncation)
                    ? nestedTruncation
                    : isOverflowed(content)
                      ? content
                      : null;
            if (!overflowTarget) {
                dismiss();
                return;
            }
            const text: string = content.textContent ?? "";
            if (!text) {
                dismiss();
                return;
            }

            const rect: DOMRect = overflowTarget.getBoundingClientRect();
            activeContainer = cellContainer;
            activeHoverTarget = overflowTarget;
            const columnTooltip: CellTooltipOptions | undefined =
                isCell && cellContainer.dataset.columnId
                    ? resolveCellTooltipRef.current?.(cellContainer.dataset.columnId)
                    : undefined;
            setTooltip({
                text,
                anchorRect: rect,
                pointer: { clientX: event.clientX, clientY: event.clientY },
                source: isCell ? "cell" : "header",
                columnId: isCell ? cellContainer.dataset.columnId : undefined,
                placement: "bottom",
                renderer: columnTooltip?.renderer ?? rendererRef.current,
                className: columnTooltip?.className ?? classNameRef.current,
            });
        };
        const handlePointerOut = (event: PointerEvent): void => {
            if (!activeContainer || !(event.target instanceof Node) || !activeContainer.contains(event.target)) return;
            if (event.relatedTarget instanceof Node && activeContainer.contains(event.relatedTarget)) return;
            dismiss();
        };

        viewport.addEventListener("pointerover", handlePointerOver);
        viewport.addEventListener("pointerout", handlePointerOut);
        viewport.addEventListener("scroll", dismiss, { capture: true, passive: true });
        window.addEventListener("scroll", dismiss, true);
        window.addEventListener("resize", dismiss);
        return () => {
            viewport.removeEventListener("pointerover", handlePointerOver);
            viewport.removeEventListener("pointerout", handlePointerOut);
            viewport.removeEventListener("scroll", dismiss, true);
            window.removeEventListener("scroll", dismiss, true);
            window.removeEventListener("resize", dismiss);
        };
    }, [viewportRef]);

    useLayoutEffect(() => {
        const element: HTMLDivElement | null = tooltipRef.current;
        if (!element || !tooltip) return;

        const rect: DOMRect = element.getBoundingClientRect();
        const left: number = Math.max(8, Math.min(tooltip.anchorRect.left, window.innerWidth - rect.width - 8));
        const belowTop: number = tooltip.anchorRect.bottom + 6;
        const placement: CellTooltipRenderContext["placement"] =
            belowTop + rect.height <= window.innerHeight - 8 ? "bottom" : "top";
        const top: number = placement === "bottom" ? belowTop : Math.max(8, tooltip.anchorRect.top - rect.height - 6);
        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
        element.dataset.placement = placement;
        const arrowX: number = tooltip.pointer?.clientX ?? tooltip.anchorRect.left + tooltip.anchorRect.width / 2;
        element.style.setProperty(
            "--omnigrid-tooltip-arrow-x",
            `${Math.max(8, Math.min(arrowX - left, rect.width - 8))}px`,
        );
        element.style.setProperty("--omnigrid-tooltip-arrow-y", placement === "bottom" ? "0px" : `${rect.height}px`);
        if (tooltip.placement !== placement) {
            setTooltip((current) => (current === tooltip ? { ...current, placement } : current));
        }
    }, [tooltip]);

    if (!tooltip) return null;

    const renderContext: CellTooltipRenderContext = {
        anchorRect: tooltip.anchorRect,
        pointer: tooltip.pointer,
        source: tooltip.source,
        columnId: tooltip.columnId,
        placement: tooltip.placement,
    };
    const content: ReactNode = tooltip.renderer ? tooltip.renderer(tooltip.text, renderContext) : tooltip.text;
    const tooltipClassName: string = ["omnigrid-cell-tooltip", tooltip.className].filter(Boolean).join(" ");
    if (!portalContainer) return null;
    return createPortal(
        <div
            ref={tooltipRef}
            className={tooltipClassName}
            role="tooltip"
            style={{ left: 0, top: 0 }}
        >
            {content}
        </div>,
        portalContainer,
    );
}
