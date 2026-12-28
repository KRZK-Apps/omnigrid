import type {
    CheckboxControl,
    GridApi,
    SlotComponentContent,
    SlotNodeContent,
    SlotNodeEvent,
    SlotRenderContext,
    UIControlDescriptor,
    UISelectOption,
} from "@omnigrid/core";
import type { Snippet } from "svelte";

import type { SvelteControlRendererParams, SvelteControlRenderers, SvelteSlotComponentRegistry } from "./types.js";

type MountControlSnippet = (
    target: HTMLElement,
    snippet: Snippet<[SvelteControlRendererParams]>,
    params: SvelteControlRendererParams,
) => void;
type RegisterControlCleanup = (cleanup: () => void) => void;

const SVG_NAMESPACE: string = "http://www.w3.org/2000/svg";

const VOID_TAGS: ReadonlySet<string> = new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
]);

const SLOT_NODE_EVENTS: Readonly<Record<string, string>> = {
    click: "click",
    change: "change",
    keydown: "keydown",
    pointerdown: "pointerdown",
    pointermove: "pointermove",
    pointerup: "pointerup",
    dblclick: "dblclick",
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function isSnippet<TParams>(value: unknown): value is Snippet<[TParams]> {
    return typeof value === "function";
}

function isSlotNodeContent<T>(value: unknown): value is SlotNodeContent<T> {
    return isRecord(value) && value.type === "node" && typeof value.tag === "string";
}

function isSlotComponentContent(value: unknown): value is SlotComponentContent {
    return isRecord(value) && value.type === "component" && typeof value.kind === "string";
}

function isCheckboxControl(value: unknown): value is CheckboxControl {
    return isRecord(value) && value.type === "@omnigrid/checkbox";
}

function isUIControlDescriptor(value: unknown): value is UIControlDescriptor {
    if (!isRecord(value) || typeof value.type !== "string" || typeof value.id !== "string") return false;
    return [
        "text",
        "number",
        "date",
        "select",
        "checkbox",
        "radio",
        "button",
        "label",
        "icon",
        "separator",
        "group",
        "multi-select",
    ].includes(value.type);
}

function iconNode<T>(grid: GridApi<T>, name: string): Element | null {
    if (!grid.icons.has(name)) return null;
    const context: SlotRenderContext<T> = { api: grid, state: grid.getState() };
    return createNode(grid.icons.get(name), context, grid, {});
}

export function resolveControlIcon<T>(grid: GridApi<T>, name: string): Element | null {
    return iconNode(grid, name);
}

function createNode<T>(
    node: SlotNodeContent<T>,
    context: SlotRenderContext<T>,
    grid: GridApi<T>,
    components: SvelteSlotComponentRegistry<T>,
    controlRenderers?: SvelteControlRenderers,
    mountControlSnippet?: MountControlSnippet,
    namespaceURI?: string,
    registerControlCleanup?: RegisterControlCleanup,
): Element {
    const elementNamespace: string | undefined = namespaceURI ?? (node.tag === "svg" ? SVG_NAMESPACE : undefined);
    const element: Element = elementNamespace
        ? document.createElementNS(elementNamespace, node.tag)
        : document.createElement(node.tag);
    for (const [name, value] of Object.entries(node.attrs ?? {})) {
        if (value === undefined || value === false) continue;
        if (value === true) {
            element.setAttribute(name, "");
        } else {
            element.setAttribute(name, String(value));
        }
    }

    for (const [name, handler] of Object.entries(node.on ?? {})) {
        const eventName: string | undefined = SLOT_NODE_EVENTS[name];
        if (!eventName || !handler) continue;
        element.addEventListener(eventName, (event: Event) => {
            if (["click", "pointerdown", "pointermove", "pointerup", "dblclick"].includes(name)) {
                event.preventDefault();
            }
            event.stopPropagation();
            const target = event.currentTarget as HTMLElement & { value?: string };
            const mouseEvent = event as MouseEvent;
            const keyboardEvent = event as KeyboardEvent;
            const pointerEvent = event as PointerEvent;
            const details: SlotNodeEvent = {
                value: target.value,
                key: keyboardEvent.key,
                clientX: pointerEvent.clientX ?? mouseEvent.clientX,
                clientY: pointerEvent.clientY ?? mouseEvent.clientY,
                button: mouseEvent.button,
            };
            handler(context, details);
        });
    }

    if (VOID_TAGS.has(node.tag)) return element;
    for (const child of node.children ?? []) {
        const rendered: Node | null = materializeSlotContent(
            child,
            context,
            grid,
            components,
            controlRenderers,
            mountControlSnippet,
            elementNamespace,
            registerControlCleanup,
        );
        if (rendered) element.appendChild(rendered);
    }
    return element;
}

function setControlClasses(element: HTMLElement, descriptor: { id?: string; className?: string }): void {
    if (descriptor.id) element.dataset.omnigridControlId = descriptor.id;
    if (descriptor.className) {
        const classNames: string[] = descriptor.className.split(/\s+/).filter(Boolean);
        element.classList.add(...classNames);
        if (classNames.includes("omnigrid-cell-editor-control")) element.tabIndex = -1;
    }
}

const DEFAULT_DATE_MONTHS: string[] = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
];
const DEFAULT_DATE_WEEKDAYS: string[] = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function parseDate(value: string): Date | null {
    if (!value) return null;
    const match: RegExpMatchArray | null = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const date: Date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(date: Date): string {
    const month: string = String(date.getMonth() + 1).padStart(2, "0");
    const day: string = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
}

function daysInMonth(year: number, month: number): number {
    return new Date(year, month + 1, 0).getDate();
}

function firstDayOfMonth(year: number, month: number): number {
    return (new Date(year, month, 1).getDay() + 6) % 7;
}

function createDatePickerControl<T>(
    descriptor: Extract<UIControlDescriptor, { type: "date" }>,
    grid: GridApi<T>,
    registerCleanup?: RegisterControlCleanup,
): HTMLDivElement {
    const wrapper: HTMLDivElement = document.createElement("div");
    wrapper.className = "omnigrid-date-picker-wrapper";
    wrapper.style.position = "relative";
    wrapper.style.display = "inline-flex";
    wrapper.style.alignItems = "center";

    const scale: string = "var(--omnigrid-scale, 1)";
    const isCellEditor: boolean = descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ?? false;
    const input: HTMLInputElement = document.createElement("input");
    input.id = descriptor.id;
    input.className = "omnigrid-control-input";
    input.type = "text";
    input.value = descriptor.value;
    input.placeholder = descriptor.placeholder ?? "";
    input.disabled = descriptor.disabled ?? false;
    input.readOnly = true;
    input.setAttribute(
        "aria-label",
        descriptor.ariaLabel ?? descriptor.label ?? descriptor.placeholder ?? descriptor.id,
    );
    if (descriptor.ariaInvalid) input.setAttribute("aria-invalid", "true");
    input.style.paddingRight = `calc(34px * ${scale})`;
    input.style.fontSize = isCellEditor ? "inherit" : `calc(12px * ${scale})`;
    setControlClasses(input, descriptor);
    wrapper.appendChild(input);

    let calendarPanel: HTMLDivElement | null = null;
    let viewDate: Date = parseDate(descriptor.value) ?? new Date();
    const months: readonly string[] =
        descriptor.locale?.months?.length === 12 ? descriptor.locale.months : DEFAULT_DATE_MONTHS;
    const weekdays: readonly string[] =
        descriptor.locale?.weekdaysShort?.length === 7 ? descriptor.locale.weekdaysShort : DEFAULT_DATE_WEEKDAYS;
    let handleOutsidePointerDown: (event: PointerEvent) => void = (): void => {};

    const closeCalendar: () => void = (): void => {
        if (!calendarPanel) return;
        document.removeEventListener("pointerdown", handleOutsidePointerDown);
        document.removeEventListener("scroll", closeCalendar, true);
        window.removeEventListener("scroll", closeCalendar);
        window.removeEventListener("resize", closeCalendar);
        calendarPanel.remove();
        calendarPanel = null;
    };

    const handleCalendarKeyDown: (event: KeyboardEvent) => void = (event: KeyboardEvent): void => {
        if (event.key === "Escape") {
            event.preventDefault();
            closeCalendar();
            input.focus({ preventScroll: true });
            return;
        }
        const target: EventTarget | null = event.target;
        const dayButton: HTMLButtonElement | null = target instanceof Element ? target.closest<HTMLButtonElement>("[data-date]") : null;
        const focusedDate: Date | null = dayButton?.dataset.date ? parseDate(dayButton.dataset.date) : null;
        if (!focusedDate) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (!dayButton?.disabled) {
                descriptor.onChange(formatDate(focusedDate));
                closeCalendar();
                input.focus({ preventScroll: true });
            }
            return;
        }
        const nextDate: Date = new Date(focusedDate);
        if (event.key === "ArrowLeft") nextDate.setDate(nextDate.getDate() - 1);
        else if (event.key === "ArrowRight") nextDate.setDate(nextDate.getDate() + 1);
        else if (event.key === "ArrowUp") nextDate.setDate(nextDate.getDate() - 7);
        else if (event.key === "ArrowDown") nextDate.setDate(nextDate.getDate() + 7);
        else if (event.key === "Home") nextDate.setDate(nextDate.getDate() - ((nextDate.getDay() + 6) % 7));
        else if (event.key === "End") nextDate.setDate(nextDate.getDate() + 6 - ((nextDate.getDay() + 6) % 7));
        else if (event.key === "PageUp" || event.key === "PageDown") {
            const delta: number = event.key === "PageUp" ? -1 : 1;
            const year: number = nextDate.getFullYear();
            const month: number = nextDate.getMonth() + delta;
            nextDate.setFullYear(year, month, Math.min(nextDate.getDate(), daysInMonth(year, month)));
        } else return;
        const nextKey: string = formatDate(nextDate);
        if (
            (descriptor.minDate !== undefined && nextKey < descriptor.minDate) ||
            (descriptor.maxDate !== undefined && nextKey > descriptor.maxDate)
        ) {
            event.preventDefault();
            return;
        }
        event.preventDefault();
        if (nextDate.getMonth() !== viewDate.getMonth() || nextDate.getFullYear() !== viewDate.getFullYear()) {
            viewDate = new Date(nextDate.getFullYear(), nextDate.getMonth(), 1);
            renderCalendar();
        }
        requestAnimationFrame(() => calendarPanel?.querySelector<HTMLButtonElement>(`[data-date="${nextKey}"]`)?.focus({ preventScroll: true }));
    };

    handleOutsidePointerDown = (event: PointerEvent): void => {
        const target: EventTarget | null = event.target;
        if (target instanceof Node && !wrapper.contains(target) && calendarPanel && !calendarPanel.contains(target)) {
            closeCalendar();
        }
    };

    const renderCalendar: (focusButton?: "previous" | "next") => void = (focusButton?: "previous" | "next"): void => {
        if (!calendarPanel) return;
        calendarPanel.replaceChildren();

        const scaleValue: string = `var(--omnigrid-scale, 1)`;
        const daySize: string = `calc(24px * ${scaleValue})`;
        const month: number = viewDate.getMonth();
        const year: number = viewDate.getFullYear();
        const selectedDate: Date | null = parseDate(descriptor.value);
        const todayKey: string = formatDate(new Date());

        const header: HTMLDivElement = document.createElement("div");
        header.className = "omnigrid-date-picker-header";
        header.style.display = "flex";
        header.style.justifyContent = "space-between";
        header.style.alignItems = "center";
        header.style.marginBottom = `calc(6px * ${scaleValue})`;

        const previousButton: HTMLButtonElement = document.createElement("button");
        previousButton.type = "button";
        previousButton.tabIndex = isCellEditor ? -1 : 0;
        previousButton.setAttribute("aria-label", "Previous month");
        previousButton.style.cssText =
            "border: none; background: transparent; cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center;";
        const previousIcon: Element | null = iconNode(grid, "chevron-left");
        if (previousIcon) previousButton.appendChild(previousIcon);
        else previousButton.textContent = "‹";
        previousButton.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            viewDate = new Date(year, month - 1, 1);
            renderCalendar("previous");
        });

        const monthLabel: HTMLSpanElement = document.createElement("span");
        monthLabel.className = "omnigrid-date-picker-month";
        monthLabel.style.fontSize = `calc(13px * ${scaleValue})`;
        monthLabel.style.fontWeight = "600";
        monthLabel.textContent = `${months[month]} ${year}`;

        const nextButton: HTMLButtonElement = document.createElement("button");
        nextButton.type = "button";
        nextButton.tabIndex = isCellEditor ? -1 : 0;
        nextButton.setAttribute("aria-label", "Next month");
        nextButton.style.cssText = previousButton.style.cssText;
        const nextIcon: Element | null = iconNode(grid, "chevron-right");
        if (nextIcon) nextButton.appendChild(nextIcon);
        else nextButton.textContent = "›";
        nextButton.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            viewDate = new Date(year, month + 1, 1);
            renderCalendar("next");
        });
        header.append(previousButton, monthLabel, nextButton);
        calendarPanel.appendChild(header);

        const dateGrid: HTMLDivElement = document.createElement("div");
        dateGrid.className = "omnigrid-date-picker-grid";
        dateGrid.setAttribute("role", "grid");
        dateGrid.style.display = "grid";
        dateGrid.style.gridTemplateColumns = `repeat(7, ${daySize})`;
        dateGrid.style.gap = `calc(2px * ${scaleValue})`;
        for (const weekday of weekdays) {
            const weekdayLabel: HTMLDivElement = document.createElement("div");
            weekdayLabel.className = "omnigrid-date-picker-weekday";
            weekdayLabel.setAttribute("role", "columnheader");
            weekdayLabel.style.textAlign = "center";
            weekdayLabel.style.fontSize = `calc(11px * ${scaleValue})`;
            weekdayLabel.style.color = "var(--omnigrid-cell-color)";
            weekdayLabel.style.background = "var(--omnigrid-grid-background)";
            weekdayLabel.style.fontWeight = "600";
            weekdayLabel.textContent = weekday;
            dateGrid.appendChild(weekdayLabel);
        }
        for (let offset: number = 0; offset < firstDayOfMonth(year, month); offset += 1) {
            const emptyCell: HTMLDivElement = document.createElement("div");
            emptyCell.setAttribute("aria-hidden", "true");
            dateGrid.appendChild(emptyCell);
        }
        for (let day: number = 1; day <= daysInMonth(year, month); day += 1) {
            const date: Date = new Date(year, month, day);
            const key: string = formatDate(date);
            const selected: boolean = selectedDate !== null && key === formatDate(selectedDate);
            const isToday: boolean = key === todayKey;
            const isOutOfRange: boolean =
                (descriptor.minDate !== undefined && key < descriptor.minDate) ||
                (descriptor.maxDate !== undefined && key > descriptor.maxDate);
            const dayButton: HTMLButtonElement = document.createElement("button");
            dayButton.type = "button";
            dayButton.tabIndex = isCellEditor ? -1 : 0;
            dayButton.disabled = (descriptor.disabled ?? false) || isOutOfRange;
            dayButton.dataset.date = key;
            dayButton.setAttribute("role", "gridcell");
            dayButton.setAttribute("aria-label", key);
            dayButton.className = [
                "omnigrid-date-picker-day",
                selected ? "omnigrid-date-picker-day-selected" : "",
                isToday ? "omnigrid-date-picker-day-today" : "",
            ]
                .filter(Boolean)
                .join(" ");
            if (selected) dayButton.setAttribute("aria-selected", "true");
            dayButton.textContent = String(day);
            dayButton.style.width = daySize;
            dayButton.style.height = daySize;
            dayButton.style.border = selected || isToday ? "1px solid var(--omnigrid-accent)" : "none";
            dayButton.style.background = selected
                ? "var(--omnigrid-cell-selected-background)"
                : isToday
                  ? "var(--omnigrid-cell-hover-background)"
                  : "transparent";
            dayButton.style.borderRadius = `calc(4px * ${scaleValue})`;
            dayButton.style.cursor = dayButton.disabled ? "not-allowed" : "pointer";
            if (dayButton.disabled) dayButton.style.opacity = "0.45";
            dayButton.style.fontSize = `calc(12px * ${scaleValue})`;
            dayButton.style.display = "flex";
            dayButton.style.alignItems = "center";
            dayButton.style.justifyContent = "center";
            dayButton.style.color = "var(--omnigrid-cell-color)";
            dayButton.addEventListener("click", (event: MouseEvent) => {
                event.stopPropagation();
                descriptor.onChange(key);
                closeCalendar();
                input.focus({ preventScroll: true });
            });
            dateGrid.appendChild(dayButton);
        }
        calendarPanel.appendChild(dateGrid);

        const actions: HTMLDivElement = document.createElement("div");
        actions.className = "omnigrid-date-picker-actions";
        const clearButton: HTMLButtonElement = document.createElement("button");
        clearButton.type = "button";
        clearButton.className = "omnigrid-date-picker-action";
        clearButton.textContent = "Clear";
        clearButton.setAttribute("aria-label", "Clear date");
        clearButton.disabled = descriptor.disabled ?? false;
        clearButton.tabIndex = isCellEditor ? -1 : 0;
        clearButton.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            descriptor.onChange("");
            closeCalendar();
            input.focus({ preventScroll: true });
        });
        const todayButton: HTMLButtonElement = document.createElement("button");
        todayButton.type = "button";
        todayButton.className = "omnigrid-date-picker-action";
        todayButton.textContent = "Today";
        todayButton.setAttribute("aria-label", "Set date to today");
        todayButton.disabled = descriptor.disabled ?? false;
        todayButton.tabIndex = isCellEditor ? -1 : 0;
        todayButton.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            descriptor.onChange(formatDate(new Date()));
            closeCalendar();
            input.focus({ preventScroll: true });
        });
        actions.append(clearButton, todayButton);
        calendarPanel.appendChild(actions);

        if (focusButton === "previous") previousButton.focus({ preventScroll: true });
        if (focusButton === "next") nextButton.focus({ preventScroll: true });
    };

    const openCalendar: () => void = (): void => {
        if (calendarPanel) {
            closeCalendar();
            return;
        }
        const anchor: DOMRect = wrapper.getBoundingClientRect();
        const panel: HTMLDivElement = document.createElement("div");
        calendarPanel = panel;
        panel.className = "omnigrid-date-picker-popup";
        panel.dataset.omnigridNestedPopup = "";
        panel.setAttribute("role", "dialog");
        panel.setAttribute("aria-label", "Date picker");
        panel.addEventListener("keydown", handleCalendarKeyDown);
        panel.style.position = "fixed";
        panel.style.left = `${anchor.left}px`;
        panel.style.top = `${anchor.bottom}px`;
        panel.style.width = `${anchor.width}px`;
        panel.style.zIndex = "2147483647";
        panel.style.background = "var(--omnigrid-grid-background)";
        panel.style.border = "1px solid var(--omnigrid-grid-border)";
        panel.style.borderRadius = `calc(6px * ${scale})`;
        panel.style.padding = `calc(8px * ${scale})`;
        panel.style.minWidth = "max-content";
        panel.style.boxShadow = "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)";
        panel.style.fontSize = `calc(12px * ${scale})`;
        panel.style.fontFamily = "system-ui, -apple-system, sans-serif";
        panel.style.color = "var(--omnigrid-cell-color)";

        const computed: CSSStyleDeclaration = getComputedStyle(wrapper);
        for (let index: number = 0; index < computed.length; index += 1) {
            const property: string = computed.item(index);
            if (property.startsWith("--omnigrid-")) {
                panel.style.setProperty(property, computed.getPropertyValue(property));
            }
        }
        document.body.appendChild(panel);
        renderCalendar();
        const initialDate: Date = parseDate(descriptor.value) ?? new Date();
        requestAnimationFrame(() =>
            panel.querySelector<HTMLButtonElement>(`[data-date="${formatDate(initialDate)}"]`)?.focus({ preventScroll: true }),
        );
        document.addEventListener("pointerdown", handleOutsidePointerDown);
        document.addEventListener("scroll", closeCalendar, { capture: true, passive: true });
        window.addEventListener("scroll", closeCalendar, { passive: true });
        window.addEventListener("resize", closeCalendar);
    };

    input.addEventListener("keydown", (event: KeyboardEvent) => {
        if (event.key === "Enter") {
            descriptor.onEnter?.();
            closeCalendar();
        } else if (event.key === " ") {
            event.preventDefault();
            if (!calendarPanel) openCalendar();
        } else if (event.key === "Escape") {
            closeCalendar();
        }
    });
    input.addEventListener("blur", (event: FocusEvent) => {
        const target: EventTarget | null = event.relatedTarget;
        if (target instanceof Node && calendarPanel?.contains(target)) return;
        closeCalendar();
    });

    const calendarButton: HTMLButtonElement = document.createElement("button");
    calendarButton.type = "button";
    calendarButton.className = "omnigrid-date-picker-button";
    calendarButton.tabIndex = isCellEditor ? -1 : 0;
    calendarButton.setAttribute("aria-label", "Open calendar");
    calendarButton.disabled = descriptor.disabled ?? false;
    calendarButton.style.position = "absolute";
    calendarButton.style.right = `calc(6px * ${scale})`;
    calendarButton.style.top = "50%";
    calendarButton.style.transform = "translateY(-50%)";
    calendarButton.style.border = "none";
    calendarButton.style.background = "transparent";
    calendarButton.style.cursor = "pointer";
    calendarButton.style.padding = "0";
    calendarButton.style.fontSize = `calc(14px * ${scale})`;
    calendarButton.style.lineHeight = "1";
    calendarButton.style.display = "flex";
    calendarButton.style.alignItems = "center";
    calendarButton.style.justifyContent = "center";
    calendarButton.style.minWidth = `calc(20px * ${scale})`;
    calendarButton.style.minHeight = `calc(20px * ${scale})`;
    const calendarIcon: Element | null = iconNode(grid, "calendar");
    if (calendarIcon) {
        const iconWrapper: HTMLSpanElement = document.createElement("span");
        iconWrapper.className = "omnigrid-icon";
        iconWrapper.appendChild(calendarIcon);
        calendarButton.appendChild(iconWrapper);
    } else {
        calendarButton.textContent = "📅";
    }
    calendarButton.addEventListener("pointerdown", (event: PointerEvent) => {
        if (isCellEditor) event.preventDefault();
    });
    calendarButton.addEventListener("click", (event: MouseEvent) => {
        event.stopPropagation();
        openCalendar();
    });
    wrapper.appendChild(calendarButton);

    registerCleanup?.(closeCalendar);
    return wrapper;
}

function createInputControl(descriptor: Extract<UIControlDescriptor, { type: "text" | "number" }>): HTMLElement {
    const wrapper: HTMLDivElement = document.createElement("div");
    wrapper.className = "omnigrid-control-input-wrapper";
    const input: HTMLInputElement = document.createElement("input");
    input.id = descriptor.id;
    input.className = "omnigrid-control-input";
    input.type = descriptor.type;
    input.value = descriptor.value;
    input.placeholder = descriptor.placeholder ?? "";
    input.disabled = descriptor.disabled ?? false;
    if ("width" in descriptor && typeof descriptor.width === "string") input.style.width = descriptor.width;
    input.setAttribute(
        "aria-label",
        descriptor.ariaLabel ?? descriptor.label ?? descriptor.placeholder ?? descriptor.id,
    );
    if (descriptor.ariaInvalid) input.setAttribute("aria-invalid", "true");
    if (descriptor.type === "text" && descriptor.maxLength !== undefined) input.maxLength = descriptor.maxLength;
    if (descriptor.type === "number") {
        if (descriptor.min !== undefined) input.min = String(descriptor.min);
        if (descriptor.max !== undefined) input.max = String(descriptor.max);
        if (descriptor.step !== undefined) input.step = String(descriptor.step);
    }
    input.addEventListener("input", () => descriptor.onChange(input.value));
    input.addEventListener("keydown", (event: KeyboardEvent) => {
        if (event.key === "Enter") descriptor.onEnter?.();
    });
    setControlClasses(input, descriptor);
    wrapper.appendChild(input);
    return wrapper;
}

function createCheckbox(
    descriptor: CheckboxControl | Extract<UIControlDescriptor, { type: "checkbox" }>,
): HTMLInputElement | HTMLLabelElement {
    const input: HTMLInputElement = document.createElement("input");
    input.type = "checkbox";
    input.checked = descriptor.checked;
    input.disabled = descriptor.disabled ?? false;
    const label: string | undefined = "label" in descriptor ? descriptor.label : undefined;
    const id: string | undefined = "id" in descriptor ? descriptor.id : undefined;
    input.setAttribute("aria-label", descriptor.ariaLabel ?? label ?? id ?? "Select row");
    if ("ariaInvalid" in descriptor && descriptor.ariaInvalid) input.setAttribute("aria-invalid", "true");
    if ("id" in descriptor) input.id = descriptor.id;
    setControlClasses(input, { id, className: "className" in descriptor ? descriptor.className : undefined });

    if ("indeterminate" in descriptor) {
        input.indeterminate = descriptor.indeterminate;
        input.classList.add("omnigrid-checkbox");
        input.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            descriptor.onChange({ shiftKey: event.shiftKey, ctrlKey: event.ctrlKey });
        });
        input.addEventListener("change", (event: Event) => event.stopPropagation());
        return input;
    }

    const wrapper: HTMLLabelElement = document.createElement("label");
    wrapper.className = "omnigrid-control-checkbox-wrapper";
    if (descriptor.disabled) wrapper.classList.add("omnigrid-control-checkbox-wrapper-disabled");
    input.className = "omnigrid-control-checkbox";
    input.addEventListener("change", () => descriptor.onChange(input.checked));
    wrapper.appendChild(input);
    if (descriptor.label) {
        const label: HTMLSpanElement = document.createElement("span");
        label.className = "omnigrid-control-checkbox-label";
        label.textContent = descriptor.label;
        wrapper.appendChild(label);
    }
    return wrapper;
}

export function materializeCheckboxControl(content: unknown): Node | null {
    return isCheckboxControl(content) ? createCheckbox(content) : null;
}

function createSelect(
    descriptor: Extract<UIControlDescriptor, { type: "select" }>,
    registerControlCleanup?: RegisterControlCleanup,
): HTMLDivElement {
    const wrapper: HTMLDivElement = document.createElement("div");
    wrapper.className = "omnigrid-select-wrapper";
    const button: HTMLButtonElement = document.createElement("button");
    button.id = descriptor.id;
    button.type = "button";
    button.className = "omnigrid-select-button";
    button.disabled = descriptor.disabled ?? false;
    if (button.disabled) button.classList.add("omnigrid-select-button-disabled");
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", `${descriptor.id}-listbox`);
    button.setAttribute("aria-label", descriptor.ariaLabel ?? descriptor.label ?? descriptor.id);
    if (descriptor.ariaInvalid) button.setAttribute("aria-invalid", "true");
    button.dataset.omnigridFilterTrigger = "";
    setControlClasses(button, descriptor);

    const value: HTMLSpanElement = document.createElement("span");
    value.className = "omnigrid-select-value";
    const selectedIndex: number = descriptor.options.findIndex((option) => option.value === descriptor.value);
    value.textContent = descriptor.options[selectedIndex]?.label ?? descriptor.options[0]?.label ?? descriptor.value;
    const arrow: HTMLSpanElement = document.createElement("span");
    arrow.className = "omnigrid-select-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "▼";
    button.append(value, arrow);
    wrapper.appendChild(button);

    let listbox: HTMLDivElement | null = null;
    let optionElements: HTMLDivElement[] = [];
    let focusedIndex: number | null = null;

    function updatePosition(): void {
        if (!listbox) return;
        const anchor: DOMRect = button.getBoundingClientRect();
        listbox.style.left = `${anchor.left}px`;
        listbox.style.top = `${anchor.bottom}px`;
        listbox.style.minWidth = `${anchor.width}px`;
    }

    function closeListbox(restoreFocus: boolean): void {
        const currentListbox: HTMLDivElement | null = listbox;
        if (currentListbox) {
            currentListbox.remove();
            listbox = null;
            optionElements = [];
            focusedIndex = null;
            document.removeEventListener("pointerdown", handleOutsidePointerDown, true);
            document.removeEventListener("scroll", updatePosition, true);
            window.removeEventListener("resize", updatePosition);
        }
        button.setAttribute("aria-expanded", "false");
        if (restoreFocus && button.isConnected) button.focus({ preventScroll: true });
    }

    function updateFocusedOption(focus: boolean): void {
        optionElements.forEach((option, index) => {
            const isFocused: boolean = index === focusedIndex;
            option.classList.toggle("omnigrid-select-option-focused", isFocused);
            option.tabIndex = isFocused ? 0 : -1;
            if (isFocused && focus) option.focus({ preventScroll: true });
        });
    }

    function moveFocus(delta: number): void {
        const start: number = focusedIndex ?? (delta > 0 ? -1 : descriptor.options.length);
        for (let index: number = start + delta; index >= 0 && index < descriptor.options.length; index += delta) {
            if (descriptor.options[index]?.disabled) continue;
            focusedIndex = index;
            updateFocusedOption(true);
            return;
        }
    }

    function selectOption(index: number): void {
        const option: UISelectOption | undefined = descriptor.options[index];
        if (!option || option.disabled) return;
        closeListbox(true);
        descriptor.onChange(option.value);
    }

    function handleListboxKeyDown(event: KeyboardEvent): void {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            moveFocus(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Home" || event.key === "End") {
            event.preventDefault();
            const delta: number = event.key === "Home" ? 1 : -1;
            const start: number = event.key === "Home" ? -1 : descriptor.options.length;
            focusedIndex = null;
            for (let index: number = start + delta; index >= 0 && index < descriptor.options.length; index += delta) {
                if (!descriptor.options[index]?.disabled) {
                    focusedIndex = index;
                    updateFocusedOption(true);
                    break;
                }
            }
        } else if ((event.key === "Enter" || event.key === " ") && focusedIndex !== null) {
            event.preventDefault();
            selectOption(focusedIndex);
        } else if (event.key === "Escape") {
            event.preventDefault();
            closeListbox(true);
        }
        event.stopPropagation();
    }

    function handleOutsidePointerDown(event: PointerEvent): void {
        const target: EventTarget | null = event.target;
        if (target instanceof Node && (wrapper.contains(target) || listbox?.contains(target))) return;
        closeListbox(false);
    }

    function openListbox(): void {
        if (listbox || button.disabled) return;
        const popup: HTMLDivElement = document.createElement("div");
        listbox = popup;
        popup.id = `${descriptor.id}-listbox`;
        popup.className = "omnigrid-select-listbox";
        popup.setAttribute("role", "listbox");
        popup.setAttribute("aria-label", descriptor.ariaLabel ?? descriptor.label ?? descriptor.id);
        popup.dataset.omnigridFilterTrigger = "";
        popup.tabIndex = -1;
        popup.addEventListener("keydown", handleListboxKeyDown);

        const popupLayer: HTMLElement | null = wrapper.closest(".omnigrid-popup")?.parentElement ?? null;
        if (popupLayer) {
            const popupLayerZIndex: string = getComputedStyle(popupLayer).zIndex;
            if (popupLayerZIndex !== "auto") popup.style.zIndex = popupLayerZIndex;
        }

        const computed: CSSStyleDeclaration = getComputedStyle(wrapper);
        for (let index: number = 0; index < computed.length; index += 1) {
            const property: string = computed.item(index);
            if (property.startsWith("--omnigrid-"))
                popup.style.setProperty(property, computed.getPropertyValue(property));
        }

        optionElements = descriptor.options.map((option: UISelectOption, index: number): HTMLDivElement => {
            const element: HTMLDivElement = document.createElement("div");
            const isSelected: boolean = option.value === descriptor.value;
            element.setAttribute("role", "option");
            element.setAttribute("aria-selected", String(isSelected));
            if (option.disabled) element.setAttribute("aria-disabled", "true");
            element.tabIndex = -1;
            element.className = ["omnigrid-select-option", isSelected ? "omnigrid-select-option-selected" : ""]
                .filter(Boolean)
                .join(" ");
            element.textContent = option.label;
            element.addEventListener("click", (event: MouseEvent) => {
                event.stopPropagation();
                selectOption(index);
            });
            element.addEventListener("focus", () => {
                focusedIndex = index;
                updateFocusedOption(false);
            });
            popup.appendChild(element);
            return element;
        });

        document.body.appendChild(popup);
        button.setAttribute("aria-expanded", "true");
        updatePosition();
        document.addEventListener("pointerdown", handleOutsidePointerDown, true);
        document.addEventListener("scroll", updatePosition, true);
        window.addEventListener("resize", updatePosition);

        focusedIndex = selectedIndex < 0 ? descriptor.options.findIndex((option) => !option.disabled) : selectedIndex;
        updateFocusedOption(true);
    }

    button.addEventListener("click", (event: MouseEvent) => {
        event.stopPropagation();
        if (listbox) closeListbox(false);
        else openListbox();
    });
    button.addEventListener("keydown", (event: KeyboardEvent) => {
        if (event.key === "Enter" && descriptor.onEnter) {
            event.preventDefault();
            descriptor.onEnter();
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openListbox();
        } else if (event.key === "Escape") {
            closeListbox(false);
        }
    });

    registerControlCleanup?.(() => closeListbox(false));
    return wrapper;
}

function createControl<T>(
    descriptor: UIControlDescriptor,
    context: SlotRenderContext<T>,
    grid: GridApi<T>,
    components: SvelteSlotComponentRegistry<T>,
    controlRenderers?: SvelteControlRenderers,
    mountControlSnippet?: MountControlSnippet,
    namespaceURI?: string,
    registerControlCleanup?: RegisterControlCleanup,
): Node | null {
    const customRenderer = controlRenderers?.[descriptor.type];
    if (customRenderer) {
        const params: SvelteControlRendererParams = {
            descriptor,
            resolveIcon: (name: string): Node | null => resolveControlIcon(grid, name),
        };
        const rendered: unknown = customRenderer(params);
        if (isSnippet<SvelteControlRendererParams>(rendered)) {
            if (!mountControlSnippet) {
                throw new TypeError("Svelte control renderers that return snippets require a mounted adapter host.");
            }
            const wrapper: HTMLDivElement = document.createElement("div");
            wrapper.style.display = "contents";
            wrapper.dataset.omnigridControlId = descriptor.id;
            mountControlSnippet(wrapper, rendered, params);
            return wrapper;
        }
        return materializeSlotContent(
            rendered,
            context,
            grid,
            components,
            controlRenderers,
            mountControlSnippet,
            namespaceURI,
            registerControlCleanup,
        );
    }

    if (descriptor.type === "text" || descriptor.type === "number") {
        return createInputControl(descriptor);
    }
    if (descriptor.type === "date") return createDatePickerControl(descriptor, grid, registerControlCleanup);
    if (descriptor.type === "checkbox") return createCheckbox(descriptor);
    if (descriptor.type === "select") return createSelect(descriptor, registerControlCleanup);

    if (descriptor.type === "group") {
        const group: HTMLDivElement = document.createElement("div");
        group.className = "omnigrid-control-group";
        group.dataset.omnigridControlId = descriptor.id;
        group.style.flexDirection = descriptor.direction ?? "row";
        if (descriptor.gap) group.style.gap = descriptor.gap;
        if (descriptor.className) group.classList.add(...descriptor.className.split(/\s+/).filter(Boolean));
        for (const child of descriptor.children) {
            const rendered: Node | null = createControl(
                child,
                context,
                grid,
                components,
                controlRenderers,
                mountControlSnippet,
                namespaceURI,
                registerControlCleanup,
            );
            if (rendered) group.appendChild(rendered);
        }
        return group;
    }

    if (descriptor.type === "label") {
        const label: HTMLDivElement = document.createElement("div");
        label.className = "omnigrid-control-label";
        label.dataset.omnigridControlId = descriptor.id;
        if (descriptor.className) label.classList.add(...descriptor.className.split(/\s+/).filter(Boolean));
        if (descriptor.icon) {
            const icon: Element | null = iconNode(grid, descriptor.icon);
            if (icon) label.appendChild(icon);
        }
        label.appendChild(document.createTextNode(descriptor.text));
        return label;
    }

    if (descriptor.type === "button") {
        const button: HTMLButtonElement = document.createElement("button");
        button.type = "button";
        button.className = "omnigrid-control-button";
        button.dataset.omnigridControlId = descriptor.id;
        button.disabled = descriptor.disabled ?? false;
        if (descriptor.variant) button.classList.add(`omnigrid-control-button-${descriptor.variant}`);
        if (descriptor.className) button.classList.add(...descriptor.className.split(/\s+/).filter(Boolean));
        if (descriptor.ariaLabel) button.setAttribute("aria-label", descriptor.ariaLabel);
        if (descriptor.tooltip) button.title = descriptor.tooltip;
        if (descriptor.width) button.style.width = descriptor.width;
        if (descriptor.icon) {
            const icon: Element | null = iconNode(grid, descriptor.icon);
            if (icon) button.appendChild(icon);
        }
        if (descriptor.text) button.appendChild(document.createTextNode(descriptor.text));
        button.addEventListener("click", descriptor.onClick);
        return button;
    }

    if (descriptor.type === "icon") {
        const icon: Element | null = iconNode(grid, descriptor.name);
        const wrapper: HTMLSpanElement = document.createElement("span");
        wrapper.dataset.omnigridControlId = descriptor.id;
        if (icon) wrapper.appendChild(icon);
        return wrapper;
    }

    if (descriptor.type === "separator") {
        const separator: HTMLDivElement = document.createElement("div");
        separator.dataset.omnigridControlId = descriptor.id;
        separator.setAttribute("role", "separator");
        separator.setAttribute("aria-orientation", descriptor.orientation ?? "horizontal");
        if (descriptor.className) separator.classList.add(...descriptor.className.split(/\s+/).filter(Boolean));
        return separator;
    }

    if (descriptor.type === "radio") {
        const group: HTMLDivElement = document.createElement("div");
        group.id = descriptor.id;
        group.className = `omnigrid-control-radio-group omnigrid-control-radio-group-${descriptor.direction ?? "row"}`;
        group.setAttribute("role", "radiogroup");
        if (descriptor.ariaLabel) group.setAttribute("aria-label", descriptor.ariaLabel);
        if (descriptor.className) group.classList.add(...descriptor.className.split(/\s+/).filter(Boolean));
        for (const option of descriptor.options) {
            const label: HTMLLabelElement = document.createElement("label");
            label.className = "omnigrid-control-radio-wrapper";
            if (descriptor.disabled) label.classList.add("omnigrid-control-radio-wrapper-disabled");
            const item: HTMLSpanElement = document.createElement("span");
            item.className = "omnigrid-control-radio-item";
            const input: HTMLInputElement = document.createElement("input");
            input.type = "radio";
            input.name = descriptor.id;
            input.value = option.value;
            input.checked = option.value === descriptor.value;
            input.disabled = descriptor.disabled ?? false;
            input.className = "omnigrid-control-radio";
            input.addEventListener("change", () => descriptor.onChange(option.value));
            const text: HTMLSpanElement = document.createElement("span");
            text.className = "omnigrid-control-radio-label";
            text.textContent = option.label;
            item.append(input, text);
            label.appendChild(item);
            group.appendChild(label);
        }
        return group;
    }

    if (descriptor.type === "multi-select") {
        const group: HTMLDivElement = document.createElement("div");
        group.className = "omnigrid-multi-select-container";
        group.dataset.omnigridControlId = descriptor.id;
        if (descriptor.className) group.classList.add(...descriptor.className.split(/\s+/).filter(Boolean));
        const searchWrapper: HTMLDivElement = document.createElement("div");
        searchWrapper.className = "omnigrid-control-input-wrapper";
        const search: HTMLInputElement = document.createElement("input");
        search.type = "text";
        search.className = "omnigrid-control-input";
        search.placeholder = descriptor.searchPlaceholder ?? "Search...";
        let clearButton: HTMLButtonElement | null = null;
        search.addEventListener("click", (event: MouseEvent) => event.stopPropagation());
        const list: HTMLDivElement = document.createElement("div");
        list.className = "omnigrid-multi-select-list";
        const optionLabels: HTMLLabelElement[] = [];

        const updateSearch: () => void = (): void => {
            const query: string = search.value.toLowerCase();
            for (let index: number = 0; index < optionLabels.length; index += 1) {
                const option = descriptor.options[index];
                const label = optionLabels[index];
                label.hidden =
                    Boolean(search.value.trim()) &&
                    !option.label.toLowerCase().includes(query) &&
                    !option.value.toLowerCase().includes(query);
            }

            if (search.value.length > 0 && !clearButton) {
                clearButton = document.createElement("button");
                clearButton.type = "button";
                clearButton.className = "omnigrid-control-clear";
                clearButton.setAttribute("aria-label", "Clear search");
                clearButton.textContent = "×";
                clearButton.addEventListener("click", (event: MouseEvent) => {
                    event.stopPropagation();
                    search.value = "";
                    updateSearch();
                    search.focus();
                });
                searchWrapper.appendChild(clearButton);
            } else if (search.value.length === 0 && clearButton) {
                clearButton.remove();
                clearButton = null;
            }
        };
        search.addEventListener("input", updateSearch);
        searchWrapper.appendChild(search);

        const allChecked: boolean =
            descriptor.options.length > 0 && descriptor.options.every((option) => option.checked);
        const someChecked: boolean =
            descriptor.options.length > 0 && !allChecked && descriptor.options.some((option) => option.checked);
        const selectAllActions: HTMLDivElement = document.createElement("div");
        selectAllActions.className = "omnigrid-multi-select-actions";
        const selectAllLabel: HTMLLabelElement = document.createElement("label");
        selectAllLabel.className = "omnigrid-multi-select-item";
        const selectAllInput: HTMLInputElement = document.createElement("input");
        selectAllInput.type = "checkbox";
        selectAllInput.className = "omnigrid-checkbox";
        selectAllInput.checked = allChecked;
        selectAllInput.indeterminate = someChecked;
        selectAllInput.addEventListener("change", () => {
            descriptor.onChange(selectAllInput.checked ? descriptor.options.map((option) => option.value) : []);
        });
        const selectAllText: HTMLSpanElement = document.createElement("span");
        selectAllText.className = "omnigrid-multi-select-label";
        selectAllText.textContent = "(Select all)";
        selectAllLabel.append(selectAllInput, selectAllText);
        selectAllActions.appendChild(selectAllLabel);

        for (const option of descriptor.options) {
            const label: HTMLLabelElement = document.createElement("label");
            label.className = "omnigrid-multi-select-item";
            const input: HTMLInputElement = document.createElement("input");
            input.type = "checkbox";
            input.className = "omnigrid-checkbox";
            input.checked = option.checked;
            input.value = option.value;
            const text: HTMLSpanElement = document.createElement("span");
            text.className = "omnigrid-multi-select-label";
            text.textContent = option.label;
            input.addEventListener("change", () => {
                const selected: Set<string> = new Set(
                    descriptor.options.filter((item) => item.checked).map((item) => item.value),
                );
                if (input.checked) selected.add(option.value);
                else selected.delete(option.value);
                descriptor.onChange(Array.from(selected));
            });
            label.append(input, text);
            list.appendChild(label);
            optionLabels.push(label);
        }
        group.append(searchWrapper, selectAllActions, list);
        return group;
    }

    throw new TypeError("The Svelte adapter received an unsupported control descriptor.");
}

export function materializeSlotContent<T>(
    content: unknown,
    context: SlotRenderContext<T>,
    grid: GridApi<T>,
    components: SvelteSlotComponentRegistry<T>,
    controlRenderers?: SvelteControlRenderers,
    mountControlSnippet?: MountControlSnippet,
    namespaceURI?: string,
    registerControlCleanup?: RegisterControlCleanup,
): Node | null {
    if (content === null || content === undefined || typeof content === "boolean") return null;
    if (typeof content === "string" || typeof content === "number") return document.createTextNode(String(content));
    if (typeof Node !== "undefined" && content instanceof Node) return content;
    if (Array.isArray(content)) {
        const fragment: DocumentFragment = document.createDocumentFragment();
        for (const child of content) {
            const rendered: Node | null = materializeSlotContent(
                child,
                context,
                grid,
                components,
                controlRenderers,
                mountControlSnippet,
                namespaceURI,
                registerControlCleanup,
            );
            if (rendered) fragment.appendChild(rendered);
        }
        return fragment;
    }
    if (isCheckboxControl(content)) return createCheckbox(content);
    if (isSlotNodeContent<T>(content)) {
        return createNode(
            content,
            context,
            grid,
            components,
            controlRenderers,
            mountControlSnippet,
            namespaceURI,
            registerControlCleanup,
        );
    }
    if (isSlotComponentContent(content)) {
        const renderer = components[content.kind];
        const value: unknown = renderer ? renderer(content.payload, context) : content.payload;
        if (typeof value === "function") {
            throw new TypeError("Svelte slot component snippets must be returned by a top-level slot renderer.");
        }
        return materializeSlotContent(
            value,
            context,
            grid,
            components,
            controlRenderers,
            mountControlSnippet,
            namespaceURI,
            registerControlCleanup,
        );
    }
    if (isRecord(content) && content.type === "html" && typeof content.html === "string") {
        const container: HTMLDivElement = document.createElement("div");
        container.innerHTML = content.html;
        return container;
    }
    if (isUIControlDescriptor(content)) {
        return createControl(
            content,
            context,
            grid,
            components,
            controlRenderers,
            mountControlSnippet,
            namespaceURI,
            registerControlCleanup,
        );
    }
    throw new TypeError("The Svelte adapter received unsupported slot content.");
}
