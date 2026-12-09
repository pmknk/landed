// Whether a navigation item is current on the shown path, so every package that builds
// the workspace navigation's items decides `current` the same way.

export interface NavigationCurrentOptions {
    /** Current only on its own page, not on the pages below it. */
    readonly exact?: boolean;
}

/** The path without its trailing slashes; the root stays `/`. */
const withoutTrailingSlash = (path: string) => path.replace(/\/+$/, '') || '/';

/**
 * Whether `pathname` is the page `to` leads to or, unless `exact`, a page below it (`to/…`).
 * Trailing slashes are ignored, and `/projects/ab` is not below `/projects/a`.
 */
export function navigationCurrent(
    pathname: string,
    to: string,
    { exact = false }: NavigationCurrentOptions = {},
): boolean {
    const shown = withoutTrailingSlash(pathname);
    const page = withoutTrailingSlash(to);
    return shown === page || (!exact && shown.startsWith(`${page}/`));
}
