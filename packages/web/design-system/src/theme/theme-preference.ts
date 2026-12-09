// What ThemeProvider and the pre-paint theme script share, so they always resolve the same
// theme. Free of React: theme-script.ts builds on it.

/** The theme a page is painted in: the value of `data-theme`. */
export const Theme = { Dark: 'dark', Light: 'light' } as const;
export type Theme = (typeof Theme)[keyof typeof Theme];

/** What the reader chooses: a theme, or `system` to follow `prefers-color-scheme`. */
export const ThemePreference = { ...Theme, System: 'system' } as const;
export type ThemePreference = (typeof ThemePreference)[keyof typeof ThemePreference];

const THEME_PREFERENCES: readonly unknown[] = Object.values(ThemePreference);

/** The localStorage key of the chosen preference. */
export const THEME_STORAGE_KEY = 'landed-theme';

/** The attribute on `<html>` (or a provider's `target`) that holds the theme. */
export const THEME_ATTRIBUTE = 'data-theme';

/** Matches when the system asks for light; anything else, or no answer, is dark. */
export const SYSTEM_LIGHT_QUERY = '(prefers-color-scheme: light)';

export function isThemePreference(value: unknown): value is ThemePreference {
    return THEME_PREFERENCES.includes(value);
}

/**
 * The ThemeProvider props that decide the theme on mount. `createThemeScript` takes the same
 * ones, so the pre-paint script resolves what the provider will.
 */
export interface ThemeOptions {
    /** The preference before the reader chooses one; `system` by default. */
    readonly defaultPreference?: ThemePreference;
    /** Controlled preference; the provider then only reports choices through `onPreferenceChange`. */
    readonly preference?: ThemePreference;
    /** Keep the chosen preference in localStorage (`landed-theme`); `true` by default. */
    readonly persist?: boolean;
    /** Locks the theme, whatever the preference, e.g. for print. */
    readonly forceTheme?: Theme;
}

/** The defaults of ThemeOptions, for ThemeProvider and createThemeScript alike. */
export const THEME_DEFAULTS = {
    defaultPreference: ThemePreference.System,
    persist: true,
} as const satisfies Required<Pick<ThemeOptions, 'defaultPreference' | 'persist'>>;
