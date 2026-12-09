// `@landed/design-system/theme-script`: kept free of React so index.html and the API's CSP can
// import it.
import {
    SYSTEM_LIGHT_QUERY,
    THEME_ATTRIBUTE,
    THEME_DEFAULTS,
    THEME_STORAGE_KEY,
    Theme,
    ThemePreference,
    type ThemeOptions,
} from './theme-preference';

export type { ThemeOptions } from './theme-preference';

/** Sets `theme` from the system preference, leaving it as it was when matchMedia throws. */
const followSystem = (indent: string): string[] => [
    `${indent}try {`,
    `${indent}    theme = matchMedia('${SYSTEM_LIGHT_QUERY}').matches ? '${Theme.Light}' : '${Theme.Dark}';`,
    `${indent}} catch (e) {}`,
];

const readStored = (): string[] => [
    '    var stored = null;',
    '    try {',
    `        stored = localStorage.getItem('${THEME_STORAGE_KEY}');`,
    '    } catch (e) {}',
];

const storedIsATheme = `    if (stored === '${Theme.Dark}' || stored === '${Theme.Light}') {`;

const setTheme = (theme: string): string =>
    `    document.documentElement.setAttribute('${THEME_ATTRIBUTE}', ${theme});`;

/** The script's body: how ThemeProvider resolves the theme on mount with these options. */
function resolveTheme({
    defaultPreference = THEME_DEFAULTS.defaultPreference,
    preference,
    persist = THEME_DEFAULTS.persist,
    forceTheme,
}: ThemeOptions): string[] {
    const fixed: Theme | undefined =
        forceTheme ?? (preference === ThemePreference.System ? undefined : preference);
    if (fixed) return [setTheme(`'${fixed}'`)];

    // A controlled preference (here `system`) wins over storage, as in ThemeProvider.
    const fallback = preference ?? defaultPreference;
    if (preference !== undefined || !persist) {
        if (fallback !== ThemePreference.System) return [setTheme(`'${fallback}'`)];
        return [`    var theme = '${Theme.Dark}';`, ...followSystem('    '), setTheme('theme')];
    }

    if (fallback === ThemePreference.System) {
        return [
            ...readStored(),
            `    var theme = '${Theme.Dark}';`,
            storedIsATheme,
            '        theme = stored;',
            '    } else {',
            ...followSystem('        '),
            '    }',
            setTheme('theme'),
        ];
    }
    return [
        ...readStored(),
        `    var theme = '${fallback}';`,
        storedIsATheme,
        '        theme = stored;',
        `    } else if (stored === '${ThemePreference.System}') {`,
        `        theme = '${Theme.Dark}';`,
        ...followSystem('        '),
        '    }',
        setTheme('theme'),
    ];
}

/**
 * The pre-paint theme script for a ThemeProvider given these props (`defaultPreference`,
 * `preference`, `persist`, `forceTheme`): inlined in `<head>` before the stylesheet, it sets
 * `data-theme` on `<html>` to exactly what that provider resolves on mount, so the page never
 * changes theme after first paint. A script built with other than the default options has
 * its own CSP hash (`'sha256-<base64>'` of its text); THEME_SCRIPT_CSP_HASH is the default's.
 */
export function createThemeScript(options: ThemeOptions = {}): string {
    return ['(function () {', ...resolveTheme(options), '})();'].join('\n');
}

/**
 * The script for a ThemeProvider with the default props: the stored `dark` or `light`;
 * otherwise (`system`, nothing or an invalid value stored, or storage blocked) the system
 * preference; dark only when matchMedia throws.
 */
export const themeScript = createThemeScript();

/**
 * The CSP source that allows `themeScript` without `unsafe-inline`: `'sha256-<base64>'` of
 * its exact text. A literal, because browsers have no synchronous SHA-256 to compute it at
 * import time; recompute it whenever the script changes.
 */
export const THEME_SCRIPT_CSP_HASH = "'sha256-Qp3TuvylILQtMwhxjrZV8+K2SXNP5N5+JOzutZ8kNog='";
