// Kept free of React, like the design system's themeScript: index.html inlines the script
// and the CSP allows it by its hash.
import { DEFAULT_LOCALE, LOCALE_STORAGE_KEY, SUPPORTED_LOCALES } from './resolve-locale';

const supportedList = SUPPORTED_LOCALES.map((locale) => `'${locale}'`).join(', ');

/**
 * Inlined in `<head>` of index.html before the stylesheet, it sets `<html lang>` before first
 * paint, exactly as `detectLocale` resolves it on mount: the stored choice when supported
 * (storage blocked counts as none), otherwise the first browser language whose primary
 * subtag is supported, otherwise the default.
 */
export const localeScript = `(function () {
    var supported = [${supportedList}];
    var locale = null;
    try {
        var stored = localStorage.getItem('${LOCALE_STORAGE_KEY}');
        if (supported.indexOf(stored) !== -1) locale = stored;
    } catch (e) {}
    var languages = navigator.languages || [];
    for (var i = 0; !locale && i < languages.length; i++) {
        var primary = String(languages[i]).split('-')[0].toLowerCase();
        if (supported.indexOf(primary) !== -1) locale = primary;
    }
    document.documentElement.setAttribute('lang', locale || '${DEFAULT_LOCALE}');
})();`;

/**
 * The CSP source that allows `localeScript` without `unsafe-inline`: `'sha256-<base64>'` of
 * its exact text. A literal, because browsers have no synchronous SHA-256 to compute it at
 * import time; recompute it whenever the script changes.
 */
export const LOCALE_SCRIPT_CSP_HASH = "'sha256-IAnQtQwpYNV9yT60JdPj+Ty2XTQ9G+BdNEZ9Vjy6RXg='";
