import {
    createContext,
    useCallback,
    useContext,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
    type RefObject,
} from 'react';
import {
    SYSTEM_LIGHT_QUERY,
    THEME_ATTRIBUTE,
    THEME_DEFAULTS,
    THEME_STORAGE_KEY,
    Theme,
    ThemePreference,
    isThemePreference,
    type ThemeOptions,
} from './theme-preference';
import { isDevelopment } from '../lib/is-development';
import { useMediaQuery } from './useMediaQuery';

export { THEME_STORAGE_KEY, Theme, ThemePreference } from './theme-preference';

/** Set for a moment while the theme changes, so colours cross-fade (motion.css). */
const SWITCHING_ATTRIBUTE = 'data-theme-switching';

/**
 * The theme options (`defaultPreference`, `preference`, `persist`, `forceTheme`) are the ones
 * `createThemeScript` takes: give both the same, so the pre-paint script agrees with the
 * provider.
 */
export interface ThemeProviderProps extends ThemeOptions {
    readonly children?: ReactNode;
    readonly onPreferenceChange?: (preference: ThemePreference) => void;
    /** The element that gets `data-theme`; `<html>` by default. */
    readonly target?: RefObject<HTMLElement | null>;
}

export interface ThemeState {
    readonly preference: ThemePreference;
    readonly theme: Theme;
    readonly setPreference: (preference: ThemePreference) => void;
    readonly forced: boolean;
}

const ThemeContext = createContext<ThemeState | null>(null);

/** The stored preference, or null when there is none, it is invalid or storage is blocked. */
function readStoredPreference(): ThemePreference | null {
    try {
        const stored = localStorage.getItem(THEME_STORAGE_KEY);
        return isThemePreference(stored) ? stored : null;
    } catch {
        return null;
    }
}

function storePreference(preference: ThemePreference): void {
    try {
        localStorage.setItem(THEME_STORAGE_KEY, preference);
    } catch {
        // Storage blocked (private mode, site data off): the choice lasts for this page only.
    }
}

/**
 * Resolves the reader's theme preference to a theme and writes it as `data-theme` on
 * `<html>` (or `target.current`). `system` follows `prefers-color-scheme` live; without
 * matchMedia the theme is dark, as in `themeScript`.
 */
export function ThemeProvider({
    children,
    defaultPreference = THEME_DEFAULTS.defaultPreference,
    preference: controlledPreference,
    onPreferenceChange,
    persist = THEME_DEFAULTS.persist,
    forceTheme,
    target,
}: ThemeProviderProps) {
    const [ownPreference, setOwnPreference] = useState<ThemePreference>(
        () => (persist ? readStoredPreference() : null) ?? defaultPreference,
    );
    const preference = controlledPreference ?? ownPreference;
    const systemTheme: Theme = useMediaQuery(SYSTEM_LIGHT_QUERY) ? Theme.Light : Theme.Dark;
    const theme: Theme =
        forceTheme ?? (preference === ThemePreference.System ? systemTheme : preference);

    // Before paint, so the page never shows another theme for a frame. A change after the first
    // paint cross-fades the colours (ADR 0050): `data-theme-switching` turns the colour
    // transitions of motion.css on for a moment; reduced motion turns them off again.
    const shownTheme = useRef<Theme | null>(null);
    useLayoutEffect(() => {
        const element = target?.current ?? document.documentElement;
        const switching = shownTheme.current !== null && shownTheme.current !== theme;
        shownTheme.current = theme;
        if (switching) element.setAttribute(SWITCHING_ATTRIBUTE, '');
        element.setAttribute(THEME_ATTRIBUTE, theme);
        if (!switching) return;
        const timer = window.setTimeout(() => element.removeAttribute(SWITCHING_ATTRIBUTE), 400);
        return () => {
            window.clearTimeout(timer);
            element.removeAttribute(SWITCHING_ATTRIBUTE);
        };
    }, [target, theme]);

    const controlled = controlledPreference !== undefined;
    const setPreference = useCallback(
        (next: ThemePreference) => {
            onPreferenceChange?.(next);
            if (controlled) return;
            setOwnPreference(next);
            if (persist) storePreference(next);
        },
        [controlled, onPreferenceChange, persist],
    );

    const state = useMemo<ThemeState>(
        () => ({ preference, theme, setPreference, forced: forceTheme !== undefined }),
        [preference, theme, setPreference, forceTheme],
    );
    return <ThemeContext.Provider value={state}>{children}</ThemeContext.Provider>;
}

let warnedOutsideProvider = false;

/** Outside a provider there is no preference to set; say so once, in development. */
function setPreferenceOutsideProvider(): void {
    if (warnedOutsideProvider || !isDevelopment()) return;
    warnedOutsideProvider = true;
    console.warn(
        'useTheme(): setPreference was called outside a ThemeProvider and does nothing. ' +
            'Render the app inside <ThemeProvider> to let the reader choose a theme.',
    );
}

function themeOnHtml(): Theme {
    return document.documentElement.getAttribute(THEME_ATTRIBUTE) === Theme.Light
        ? Theme.Light
        : Theme.Dark;
}

function subscribeToThemeOnHtml(onChange: () => void): () => void {
    const observer = new MutationObserver(onChange);
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: [THEME_ATTRIBUTE],
    });
    return () => observer.disconnect();
}

const noSubscription = () => () => undefined;
/** Without a document (a server render) and inside a provider, where it goes unused. */
const darkTheme = (): Theme => Theme.Dark;

/**
 * The theme of the nearest ThemeProvider. Outside one, the theme on `<html>` (dark when
 * unset or without a document), following changes to it, and a `setPreference` that does
 * nothing (with a warning in development).
 */
export function useTheme(): ThemeState {
    const state = useContext(ThemeContext);
    const htmlTheme = useSyncExternalStore(
        state ? noSubscription : subscribeToThemeOnHtml,
        state ? darkTheme : themeOnHtml,
        darkTheme,
    );
    const outside = useMemo<ThemeState>(
        () => ({
            preference: htmlTheme,
            theme: htmlTheme,
            setPreference: setPreferenceOutsideProvider,
            forced: false,
        }),
        [htmlTheme],
    );
    return state ?? outside;
}
