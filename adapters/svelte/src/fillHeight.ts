function stylesheetHasHeightRule(rules: CSSRuleList, element: HTMLElement): boolean {
    for (const rule of Array.from(rules)) {
        if (rule instanceof CSSStyleRule) {
            const height: string = rule.style.height.trim();
            if (height !== "" && height !== "auto" && element.matches(rule.selectorText)) return true;
            continue;
        }

        if (rule instanceof CSSMediaRule && !window.matchMedia(rule.conditionText).matches) continue;
        if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue;

        if ("cssRules" in rule && stylesheetHasHeightRule((rule as CSSGroupingRule).cssRules, element)) {
            return true;
        }

        if (rule instanceof CSSImportRule && rule.styleSheet) {
            const importedStylesheet: CSSStyleSheet = rule.styleSheet;
            if (stylesheetHasExplicitHeight(importedStylesheet, element)) return true;
        }
    }

    return false;
}

function stylesheetHasExplicitHeight(stylesheet: CSSStyleSheet, element: HTMLElement): boolean {
    const href: string | null = stylesheet.href;
    const sameOrigin: boolean = href === null || new URL(href, document.baseURI).origin === document.location.origin;
    return sameOrigin && stylesheetHasHeightRule(stylesheet.cssRules, element);
}

/** Finds a fixed height declared inline or in an accessible stylesheet rule. */
export function hasExplicitFillParentHeight(element: HTMLElement): boolean {
    const inlineHeight: string = element.style.height.trim();
    if (inlineHeight !== "") return inlineHeight !== "auto";

    for (const stylesheet of Array.from(document.styleSheets)) {
        if (stylesheetHasExplicitHeight(stylesheet, element)) return true;
    }

    return false;
}

/** Returns whether an element receives a bounded height through its flex ancestors. */
export function hasBoundedFillHeight(element: HTMLElement): boolean {
    if (hasExplicitFillParentHeight(element)) return true;

    const flexContainer: HTMLElement | null = element.parentElement;
    if (!flexContainer) return false;

    const itemStyles: CSSStyleDeclaration = getComputedStyle(element);
    const flexContainerStyles: CSSStyleDeclaration = getComputedStyle(flexContainer);
    return hasBoundedFlexHeight(
        Number.parseFloat(itemStyles.flexGrow) || 0,
        flexContainerStyles.display,
        flexContainerStyles.flexDirection,
        hasBoundedFillHeight(flexContainer),
        Number.parseFloat(flexContainerStyles.minHeight) || 0,
        itemStyles.alignSelf,
        flexContainerStyles.alignItems,
    );
}

/** Returns whether the measured parent height has a CSS constraint rather than being content-driven. */
export function hasBoundedFillParentHeight(
    parentHeightWasDefined: boolean,
    inlineHeight: string,
    minHeight: number,
    contentHeight: number,
): boolean {
    const hasInlineHeight: boolean = inlineHeight !== "";
    const hasDefinedHeight: boolean = hasInlineHeight ? inlineHeight !== "auto" : parentHeightWasDefined;
    const isBoundedByMinHeight: boolean = minHeight > 0 && contentHeight <= minHeight;
    return hasDefinedHeight || isBoundedByMinHeight;
}

/** Returns whether a flex item can inherit a bounded height from its flex container. */
export function hasBoundedFlexHeight(
    flexGrow: number,
    containerDisplay: string,
    containerFlexDirection: string,
    containerHeightWasDefined: boolean,
    containerMinHeight: number,
    itemAlignSelf: string,
    containerAlignItems: string,
): boolean {
    const isFlexContainer: boolean = containerDisplay === "flex" || containerDisplay === "inline-flex";
    const hasBoundedContainerHeight: boolean = containerHeightWasDefined || containerMinHeight > 0;
    if (!isFlexContainer || !hasBoundedContainerHeight) return false;

    const fillsVerticalMainAxis: boolean =
        (containerFlexDirection === "column" || containerFlexDirection === "column-reverse") && flexGrow > 0;
    const fillsStretchedCrossAxis: boolean =
        containerFlexDirection !== "column" &&
        containerFlexDirection !== "column-reverse" &&
        (itemAlignSelf === "stretch" ||
            (itemAlignSelf === "auto" && (containerAlignItems === "stretch" || containerAlignItems === "normal")));

    return fillsVerticalMainAxis || fillsStretchedCrossAxis;
}
