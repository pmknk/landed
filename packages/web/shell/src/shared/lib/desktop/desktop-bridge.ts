// Landed Desktop: the app's window exposes `window.landedDesktop` (its preload, context
// isolation on); the web app is in desktop mode exactly when it is there. Every domain reads
// it through these helpers, never through `window` directly.
import type { DesktopEvent, DesktopUpdateState, LandedDesktopBridge } from '@landed/contracts';
import { useEffect, useRef, useState } from 'react';

declare global {
    interface Window {
        readonly landedDesktop?: LandedDesktopBridge;
    }
}

/** The desktop bridge, or null in a browser. */
export function desktopBridge(): LandedDesktopBridge | null {
    return typeof window === 'undefined' ? null : (window.landedDesktop ?? null);
}

/** The desktop bridge (null in a browser); it never changes while the page lives. */
export function useDesktopBridge(): LandedDesktopBridge | null {
    const [bridge] = useState(desktopBridge);
    return bridge;
}

/** Calls `listener` with every event Landed Desktop sends; nothing in a browser. */
export function useDesktopEvents(listener: (event: DesktopEvent) => void): void {
    const latest = useRef(listener);
    latest.current = listener;
    useEffect(() => {
        const stop = desktopBridge()?.onEvent((event) => latest.current(event));
        return () => {
            if (typeof stop === 'function') stop();
        };
    }, []);
}

/** Where Landed Desktop's updates are; null in a browser. */
export function useDesktopUpdate(): DesktopUpdateState | null {
    const bridge = useDesktopBridge();
    const [state, setState] = useState<DesktopUpdateState | null>(null);
    useEffect(() => {
        if (bridge === null) return;
        let live = true;
        void bridge.updates.state().then((current) => {
            if (live) setState(current);
        });
        return () => {
            live = false;
        };
    }, [bridge]);
    useDesktopEvents((event) => {
        if (event.type === 'update') setState(event.update);
    });
    return state;
}
