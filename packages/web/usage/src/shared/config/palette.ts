import { Theme } from '@landed/design-system';

// The chart colours. Categorical series take the slots in a fixed order, so a colour follows
// its entity (a model family, a kind, a project), never its rank. Each theme has its own steps of
// the same four hues, picked for its surface rather than flipped automatically. Text never
// wears these colours: values and labels use the text tokens; a swatch beside them carries
// the identity. Spend over time uses one sequential blue ramp, light to dark (dark: dim to
// bright), and the live line the theme's "ok" green.

/** Blue, orange, aqua, yellow; slot -1 is a neutral grey ("Other"). */
const SERIES: Readonly<Record<Theme, readonly string[]>> = {
    [Theme.Light]: ['#257de0', '#f47230', '#00b894', '#f2a600'],
    [Theme.Dark]: ['#338ced', '#e76624', '#00a888', '#d28e05'],
};
const OTHER: Readonly<Record<Theme, string>> = {
    [Theme.Light]: '#9aa0a8',
    [Theme.Dark]: '#6b6f76',
};

/** The heatmap's steps: none, then six bins from little to most. */
export const HEAT_RAMP: Readonly<Record<Theme, readonly string[]>> = {
    [Theme.Light]: ['#f1f4f9', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#1b64be', '#0e3d7e'],
    [Theme.Dark]: ['#1f2023', '#0f3a73', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#b6d5f8'],
};

/** The KPI sparklines' colour, and the live card's. */
export const SPARK = { neutral: 'var(--primary)', live: 'var(--ok)' } as const;

/** The colour of a series slot in a theme. */
export function seriesColor(theme: Theme, slot: number): string {
    return SERIES[theme][slot] ?? OTHER[theme];
}
