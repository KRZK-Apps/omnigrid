import type {
    ChangeEvent,
    FocusEvent,
    KeyboardEvent,
    MouseEvent as ReactMouseEvent,
    PointerEvent as ReactPointerEvent,
    ReactNode,
} from "react";
import { createElement, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { UIDateInputControl, UIInputControl } from "@omnigrid/core";

import { useOmnigridPortalContainer } from "../portalContext.js";

const MONTHS: string[] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const DAYS: string[] = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function parseDate(value: string): Date | null {
    if (!value) return null;
    const m: RegExpMatchArray | null = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return null;
    const d: Date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime())) return null;
    return d;
}

function formatDate(d: Date): string {
    const y: number = d.getFullYear();
    const monthNum: number = d.getMonth() + 1;
    const m: string = String(monthNum).padStart(2, "0");
    const day: string = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function daysInMonth(year: number, month: number): number {
    return new Date(year, month + 1, 0).getDate();
}

function firstDayOfMonth(year: number, month: number): number {
    // 0 = Monday ... 6 = Sunday
    return ((new Date(year, month, 1).getDay() + 6) % 7);
}

/**
 * Custom calendar date picker. Renders a text input with a monochrome calendar
 * icon and a clear (×) button inside the field on the right. Clicking the
 * calendar icon opens a portal-rendered month grid positioned directly below
 * the input trigger.
 *
 * Scales via CSS variables: `--omnigrid-scale`, `--omnigrid-control-size`.
 * Themes via `--omnigrid-*` CSS variables inherited from the host page.
 */
export interface DatePickerControlProps {
    descriptor: UIInputControl;
    resolveIcon?: (name: string) => ReactNode;
    monthNames?: string[];
    dayNames?: string[];
}

export function DatePickerControl({ descriptor, resolveIcon, monthNames, dayNames }: DatePickerControlProps): ReactNode {
    const portalContainer: HTMLElement | null = useOmnigridPortalContainer();
    const localeMonths: readonly string[] | undefined = (descriptor as UIDateInputControl).locale?.months;
    const localeWeekdays: readonly string[] | undefined = (descriptor as UIDateInputControl).locale?.weekdaysShort;
    const months: string[] = localeMonths && localeMonths.length === 12
        ? [...localeMonths]
        : monthNames && monthNames.length === 12
            ? monthNames
            : MONTHS;
    const days: string[] = localeWeekdays && localeWeekdays.length === 7
        ? [...localeWeekdays]
        : dayNames && dayNames.length === 7
            ? dayNames
            : DAYS;
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [viewYear, setViewYear] = useState<number>(() => {
        const d: Date | null = parseDate(descriptor.value);
        return d ? d.getFullYear() : new Date().getFullYear();
    });
    const [viewMonth, setViewMonth] = useState<number>(() => {
        const d: Date | null = parseDate(descriptor.value);
        return d ? d.getMonth() : new Date().getMonth();
    });
    const viewRef = useRef({ year: viewYear, month: viewMonth });
    viewRef.current = { year: viewYear, month: viewMonth };
    const inputRef = useRef<HTMLInputElement | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const calendarRef = useRef<HTMLDivElement | null>(null);
    const [anchorRect, setAnchorRect] = useState<{ x: number; y: number; width: number } | null>(null);

    const selectedDate: Date | null = parseDate(descriptor.value);
    const isCellEditor: boolean = descriptor.className?.split(/\s+/).includes("omnigrid-cell-editor-control") ?? false;

    const today: Date = new Date();
    const todayKey: string = formatDate(today);

    const scale: string = `var(--omnigrid-scale, 1)`;

    const handleInputChange = (event: ChangeEvent<HTMLInputElement>): void => {
        // Allow free text; onBlur/Enter commits via parent debounce.
    };

    const handleInputBlur = (event: FocusEvent<HTMLInputElement>): void => {
        const target: EventTarget | null = event.relatedTarget;
        if (target instanceof Node && calendarRef.current?.contains(target)) return;
        setIsOpen(false);
    };

    const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
        if (event.key === "Enter") {
            descriptor.onEnter?.();
            setIsOpen(false);
        } else if (event.key === " ") {
            event.preventDefault();
            setIsOpen(true);
        } else if (event.key === "Escape") {
            setIsOpen(false);
            inputRef.current?.focus({ preventScroll: true });
        }
    };

    const handleCalendarKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === "Escape") {
            event.preventDefault();
            setIsOpen(false);
            inputRef.current?.focus({ preventScroll: true });
            return;
        }
        const target: EventTarget | null = event.target;
        const dayButton: HTMLButtonElement | null =
            target instanceof Element ? target.closest<HTMLButtonElement>("[data-date]") : null;
        const focusedDate: Date | null = dayButton?.dataset.date ? parseDate(dayButton.dataset.date) : null;
        if (!focusedDate) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            selectDate(focusedDate);
            return;
        }
        let nextDate: Date = new Date(focusedDate);
        if (event.key === "ArrowLeft" && !event.altKey) nextDate.setDate(nextDate.getDate() - 1);
        else if (event.key === "ArrowRight" && !event.altKey) nextDate.setDate(nextDate.getDate() + 1);
        else if (event.key === "ArrowUp") nextDate.setDate(nextDate.getDate() - 7);
        else if (event.key === "ArrowDown") nextDate.setDate(nextDate.getDate() + 7);
        else if (event.key === "Home") nextDate.setDate(nextDate.getDate() - ((nextDate.getDay() + 6) % 7));
        else if (event.key === "End") nextDate.setDate(nextDate.getDate() + (6 - ((nextDate.getDay() + 6) % 7)));
        else if (
            (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) ||
            event.key === "PageUp" ||
            event.key === "PageDown"
        ) {
            const delta: number = event.key === "PageUp" || event.key === "ArrowLeft" ? -1 : 1;
            const day: number = nextDate.getDate();
            if ((event.key === "PageUp" || event.key === "PageDown") && (event.ctrlKey || event.metaKey)) {
                const year: number = nextDate.getFullYear() + delta;
                nextDate = new Date(year, nextDate.getMonth(), Math.min(day, daysInMonth(year, nextDate.getMonth())));
            } else {
                const month: number = nextDate.getMonth() + delta;
                nextDate = new Date(nextDate.getFullYear(), month, Math.min(day, daysInMonth(nextDate.getFullYear(), month)));
            }
        } else return;
        event.preventDefault();
        if (nextDate.getMonth() !== viewRef.current.month || nextDate.getFullYear() !== viewRef.current.year) {
            viewRef.current = { year: nextDate.getFullYear(), month: nextDate.getMonth() };
            setViewYear(nextDate.getFullYear());
            setViewMonth(nextDate.getMonth());
        }
        window.requestAnimationFrame(() => calendarRef.current?.querySelector<HTMLButtonElement>(`[data-date="${formatDate(nextDate)}"]`)?.focus({ preventScroll: true }));
    };

    const handleClear = (event: ReactMouseEvent<HTMLButtonElement>): void => {
        event.stopPropagation();
        descriptor.onChange("");
        setIsOpen(false);
        inputRef.current?.focus({ preventScroll: true });
    };

    const handleToday = (event: ReactMouseEvent<HTMLButtonElement>): void => {
        event.stopPropagation();
        descriptor.onChange(todayKey);
        setIsOpen(false);
        inputRef.current?.focus({ preventScroll: true });
    };

    const handleToggle = (event: MouseEvent): void => {
        event.stopPropagation();
        setIsOpen((prev) => !prev);
    };

    const handleCalendarPointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
        if (isCellEditor) event.preventDefault();
    };

    const selectDate = (date: Date): void => {
        descriptor.onChange(formatDate(date));
        setIsOpen(false);
        inputRef.current?.focus({ preventScroll: true });
    };

    const handleSelectDay = (day: number, event: ReactMouseEvent): void => {
        event.stopPropagation();
        selectDate(new Date(viewYear, viewMonth, day));
    };

    const handlePrevMonth = (event: ReactMouseEvent<HTMLButtonElement>): void => {
        event.stopPropagation();
        const m: number = viewRef.current.month;
        const y: number = viewRef.current.year;
        const nextMonth: number = m === 0 ? 11 : m - 1;
        const nextYear: number = nextMonth === 11 ? y - 1 : y;
        viewRef.current = { year: nextYear, month: nextMonth };
        setViewMonth(nextMonth);
        setViewYear(nextYear);
    };

    const handleNextMonth = (event: ReactMouseEvent<HTMLButtonElement>): void => {
        event.stopPropagation();
        const m: number = viewRef.current.month;
        const y: number = viewRef.current.year;
        const nextMonth: number = m === 11 ? 0 : m + 1;
        const nextYear: number = nextMonth === 0 ? y + 1 : y;
        viewRef.current = { year: nextYear, month: nextMonth };
        setViewMonth(nextMonth);
        setViewYear(nextYear);
    };

    const daysCount: number = daysInMonth(viewYear, viewMonth);
    const startOffset: number = firstDayOfMonth(viewYear, viewMonth);

    const wrapIcon = (icon: ReactNode | null): ReactNode | null =>
        icon ? createElement("span", { className: "omnigrid-icon" }, icon) : null;

    const calendarIcon: ReactNode = typeof resolveIcon === "function"
        ? wrapIcon(resolveIcon("calendar") ?? null)
        : null;

    const prevIcon: ReactNode = typeof resolveIcon === "function"
        ? wrapIcon(resolveIcon("chevron-left") ?? null)
        : null;
    const nextIcon: ReactNode = typeof resolveIcon === "function"
        ? wrapIcon(resolveIcon("chevron-right") ?? null)
        : null;

    const daySize: string = `calc(24px * ${scale})`;
    const dayFontSize: string = `calc(12px * ${scale})`;
    const headerFontSize: string = `calc(13px * ${scale})`;
    const weekdayFontSize: string = `calc(11px * ${scale})`;
    const popupPadding: string = `calc(8px * ${scale})`;
    const popupGap: string = `calc(2px * ${scale})`;
    const popupBorderRadius: string = `calc(6px * ${scale})`;
    const monthLabelMarginBottom: string = `calc(6px * ${scale})`;
    const inputPaddingRight: string = `calc(34px * ${scale})`;

    // Open the calendar below the trigger, portaled to document.body so it is
    // not clipped by the parent popup and stays on top of it.
    useEffect(() => {
        if (!isOpen || !wrapperRef.current) return;
        const rect: DOMRect = wrapperRef.current.getBoundingClientRect();
        setAnchorRect({ x: rect.left, y: rect.bottom, width: rect.width });
        const reposition = (): void => {
            setIsOpen(false);
        };
        document.addEventListener("scroll", reposition, { capture: true, passive: true });
        window.addEventListener("scroll", reposition, { passive: true });
        window.addEventListener("resize", reposition);
        return (): void => {
            document.removeEventListener("scroll", reposition, true);
            window.removeEventListener("scroll", reposition);
            window.removeEventListener("resize", reposition);
        };
    }, [isOpen, descriptor.value]);

    useEffect(() => {
        if (!isOpen || !anchorRect) return;
        const wrapper: HTMLDivElement | null = wrapperRef.current;
        const panel: HTMLDivElement | null = calendarRef.current;
        if (!wrapper || !panel) return;
        const computed: CSSStyleDeclaration = window.getComputedStyle(wrapper);
        for (let index: number = 0; index < computed.length; index += 1) {
            const property: string = computed.item(index);
            if (property.startsWith("--omnigrid-")) {
                panel.style.setProperty(property, computed.getPropertyValue(property));
            }
        }
        const view: { year: number; month: number } = viewRef.current;
        const focusDate: Date =
            selectedDate && selectedDate.getFullYear() === view.year && selectedDate.getMonth() === view.month
                ? selectedDate
                : new Date(view.year, view.month, 1);
        calendarRef.current
            ?.querySelector<HTMLButtonElement>(`[data-date="${formatDate(focusDate)}"]`)
            ?.focus({ preventScroll: true });
    }, [isOpen, anchorRect, descriptor.value]);

    // Close the calendar when clicking outside the trigger and the calendar itself.
    useEffect(() => {
        if (!isOpen) return undefined;
        const handlePointerDown = (event: PointerEvent): void => {
            const target: EventTarget | null = event.target;
            if (
                target instanceof Node &&
                wrapperRef.current &&
                !wrapperRef.current.contains(target) &&
                calendarRef.current &&
                !calendarRef.current.contains(target)
            ) {
                setIsOpen(false);
            }
        };
        document.addEventListener("pointerdown", handlePointerDown);
        return () => document.removeEventListener("pointerdown", handlePointerDown);
    }, [isOpen]);

    const calendarPanel: ReactNode | null = isOpen && anchorRect
        ? createElement(
              "div",
              {
                  key: "calendar-panel",
                  className: "omnigrid-date-picker-popup",
                  "data-omnigrid-nested-popup": "",
                  ref: calendarRef,
                  role: "dialog",
                  "aria-label": "Date picker",
                  "aria-description":
                      "Use arrow keys to move by day. Page Up and Page Down change month; Alt plus Left or Right also changes month. Ctrl or Command plus Page Up or Page Down changes year.",
                  onKeyDown: handleCalendarKeyDown,
                  style: {
                      position: "fixed",
                      left: anchorRect.x,
                      top: anchorRect.y,
                      width: anchorRect.width,
                      zIndex: 2000,
                      background: "var(--omnigrid-grid-background)",
                      border: `1px solid var(--omnigrid-grid-border)`,
                      borderRadius: popupBorderRadius,
                      padding: popupPadding,
                      // The fixed-width day tracks can be wider than the date input trigger.
                      minWidth: "max-content",
                      boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)",
                      fontSize: `calc(12px * ${scale})`,
                      fontFamily: "system-ui, -apple-system, sans-serif",
                      color: "var(--omnigrid-cell-color)",
                  },
              },
              createElement(
                  "div",
                  { className: "omnigrid-date-picker-header", style: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: monthLabelMarginBottom } },
                  createElement(
                      "button",
                      {
                          type: "button",
                          "aria-label": "Previous month",
                          onClick: handlePrevMonth,
                          tabIndex: isCellEditor ? -1 : undefined,
                          style: {
                              border: "none",
                              background: "transparent",
                              cursor: "pointer",
                              padding: 0,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                          },
                      },
                      prevIcon ?? "‹",
                  ),
                  createElement(
                      "span",
                      {
                          className: "omnigrid-date-picker-month",
                          "aria-live": "polite",
                          style: { fontSize: headerFontSize, fontWeight: "600" },
                      },
                      `${months[viewMonth]} ${viewYear}`,
                  ),
                  createElement(
                      "button",
                      {
                          type: "button",
                          "aria-label": "Next month",
                          onClick: handleNextMonth,
                          tabIndex: isCellEditor ? -1 : undefined,
                          style: {
                              border: "none",
                              background: "transparent",
                              cursor: "pointer",
                              padding: 0,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                          },
                      },
                      nextIcon ?? "›",
                  ),
              ),
              createElement(
                  "div",
                  {
                      className: "omnigrid-date-picker-grid",
                          role: "grid",
                      style: {
                          display: "grid",
                          gridTemplateColumns: `repeat(7, ${daySize})`,
                          gap: popupGap,
                      },
                  },
                  days.map((day) =>
                      createElement(
                          "div",
                          {
                              key: day,
                              className: "omnigrid-date-picker-weekday",
                              role: "columnheader",
                              style: {
                                  textAlign: "center",
                                  fontSize: weekdayFontSize,
                                  color: "var(--omnigrid-cell-color)",
                                  background: "var(--omnigrid-grid-background)",
                                  fontWeight: "600",
                              },
                          },
                          day,
                      ),
                  ),
                  Array.from({ length: daysCount }, (_, i) => {
                      const day: number = i + 1;
                      const d: Date = new Date(viewYear, viewMonth, day);
                      const key: string = formatDate(d);
                      const selected: boolean = selectedDate ? key === formatDate(selectedDate) : false;
                      const isToday: boolean = key === todayKey;
                      return createElement(
                          "button",
                          {
                              key,
                              type: "button",
                              className: [
                                  "omnigrid-date-picker-day",
                                  selected ? "omnigrid-date-picker-day-selected" : null,
                                  isToday ? "omnigrid-date-picker-day-today" : null,
                              ]
                                  .filter(Boolean)
                                  .join(" "),
                              "aria-selected": selected || undefined,
                              "aria-label": `${months[viewMonth]} ${day}, ${viewYear}`,
                              "data-date": key,
                              role: "gridcell",
                              onClick: (event) => handleSelectDay(day, event),
                              tabIndex: isCellEditor || (!selected && !isToday && day !== 1) ? -1 : undefined,
                              style: {
                                  width: daySize,
                                  height: daySize,
                                  border: selected || isToday
                                      ? `1px solid var(--omnigrid-accent)`
                                      : "none",
                                  background: selected
                                      ? "var(--omnigrid-cell-selected-background)"
                                      : isToday
                                          ? "var(--omnigrid-cell-hover-background)"
                                          : "transparent",
                                  borderRadius: `calc(4px * ${scale})`,
                                  cursor: "pointer",
                                  fontSize: dayFontSize,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  color: "var(--omnigrid-cell-color)",
                              },
                          },
                          day,
                      );
                  }),
              ),
              createElement(
                  "div",
                  { className: "omnigrid-date-picker-actions" },
                  createElement(
                      "button",
                      {
                          type: "button",
                          className: "omnigrid-date-picker-action",
                          "aria-label": "Clear date",
                          onClick: handleClear,
                          tabIndex: isCellEditor ? -1 : undefined,
                      },
                      "Clear",
                  ),
                  createElement(
                      "button",
                      {
                          type: "button",
                          className: "omnigrid-date-picker-action",
                          "aria-label": "Set date to today",
                          onClick: handleToday,
                          tabIndex: isCellEditor ? -1 : undefined,
                      },
                      "Today",
                  ),
              ),
          )
        : null;
    const calendarPortalTarget: HTMLElement | null =
        portalContainer ?? (typeof document === "undefined" ? null : document.body);
    const calendar: ReactNode | null =
        calendarPanel && calendarPortalTarget ? createPortal(calendarPanel, calendarPortalTarget) : calendarPanel;

    return createElement("div", {
        ref: wrapperRef,
        className: "omnigrid-date-picker-wrapper",
        style: {
            position: "relative",
            display: "inline-flex",
            alignItems: "center",
        },
    }, [
        createElement("input", {
            key: "input",
            ref: inputRef,
            id: descriptor.id,
            className: ["omnigrid-control-input", descriptor.className].filter(Boolean).join(" "),
            type: "text",
            value: descriptor.value,
            placeholder: descriptor.placeholder,
            disabled: descriptor.disabled,
            "aria-label": descriptor.ariaLabel ?? descriptor.label ?? descriptor.placeholder,
            "aria-invalid": descriptor.ariaInvalid || undefined,
            tabIndex: isCellEditor ? -1 : undefined,
            autoFocus: isCellEditor,
            onChange: handleInputChange,
            onBlur: handleInputBlur,
            onKeyDown: handleInputKeyDown,
            readOnly: true,
            style: {
                paddingRight: inputPaddingRight,
                fontSize: isCellEditor ? "inherit" : `calc(12px * ${scale})`,
            },
        }),
        createElement(
            "button",
            {
                key: "calendar",
                ref: buttonRef,
                type: "button",
                className: "omnigrid-date-picker-button",
                "aria-label": "Open calendar",
                onPointerDown: handleCalendarPointerDown,
                onClick: handleToggle,
                disabled: descriptor.disabled,
                tabIndex: isCellEditor ? -1 : undefined,
                style: {
                    position: "absolute",
                    right: `calc(6px * ${scale})`,
                    top: "50%",
                    transform: "translateY(-50%)",
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    padding: 0,
                    fontSize: `calc(14px * ${scale})`,
                    lineHeight: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: `calc(20px * ${scale})`,
                    minHeight: `calc(20px * ${scale})`,
                },
            },
            calendarIcon ?? "📅",
        ),
        calendar,
    ]);
}
