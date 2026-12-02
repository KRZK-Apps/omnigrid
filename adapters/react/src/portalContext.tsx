import type { ReactNode } from "react";
import { createContext, useContext, useRef } from "react";

export interface OmnigridPortalContextValue {
    portalContainer: HTMLElement | null;
    rootElement: HTMLElement | null;
    setRootElement: (node: HTMLElement | null) => void;
}

export const OmnigridPortalContext = createContext<OmnigridPortalContextValue>({
    portalContainer: null,
    rootElement: null,
    setRootElement: () => {},
});

export function useOmnigridPortalContainer(): HTMLElement | null {
    return useContext(OmnigridPortalContext).portalContainer;
}

export function useOmnigridRootElement(): HTMLElement | null {
    return useContext(OmnigridPortalContext).rootElement;
}

export function OmnigridPortalProvider({ children }: { children: ReactNode }): ReactNode {
    const portalContainerRef = useRef<HTMLDivElement | null>(null);
    const rootElementRef = useRef<HTMLElement | null>(null);

    return (
        <OmnigridPortalContext.Provider
            value={{
                portalContainer: portalContainerRef.current ?? null,
                rootElement: rootElementRef.current,
                setRootElement: (node: HTMLElement | null) => {
                    rootElementRef.current = node;
                },
            }}
        >
            <div
                ref={portalContainerRef}
                style={{
                    position: "fixed",
                    top: 0,
                    left: 0,
                    width: 0,
                    height: 0,
                    overflow: "visible",
                    zIndex: 2147483647,
                }}
            />
            {children}
        </OmnigridPortalContext.Provider>
    );
}
