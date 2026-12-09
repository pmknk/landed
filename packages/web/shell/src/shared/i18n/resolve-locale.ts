// Which language the app speaks (ADR 0007): the stored choice, then the browser's languages,
// then English. Free of React and i18next, so the pre-paint locale script mirrors it.

/** The languages the app speaks: English only for now; a new one adds its JSON files. */
export const Locale = { En: 'en' } as const;
export type Locale = (typeof Locale)[keyof typeof Locale];

export const SUPPORTED_LOCALES = [Locale.En] as const;

/** The language when nothing stored or offered by the browser is supported. */
export const DEFAULT_LOCALE: Locale = Locale.En;

/** The localStorage key of the reader's chosen locale. Nothing writes it yet. */
export const LOCALE_STORAGE_KEY = 'landed-locale';

export interface LocaleSources {
    /** Reads the stored choice; may throw when storage is blocked. */
    readonly stored: () => string | null;
    /** The browser's languages, most preferred first (`navigator.languages`). */
    readonly languages: readonly string[];
}

function isLocale(value: unknown): value is Locale {
    return SUPPORTED_LOCALES.some((locale) => locale === value);
}

function readStored(stored: () => string | null): string | null {
    try {
        return stored();
    } catch {
        return null;
    }
}

/** `de-AT` → `de`: the primary subtag, in any case. */
function primarySubtag(language: string): string {
    return language.split('-')[0]?.toLowerCase() ?? '';
}

export function resolveLocale({ stored, languages }: LocaleSources): Locale {
    const choice = readStored(stored);
    if (isLocale(choice)) return choice;
    return languages.map(primarySubtag).find(isLocale) ?? DEFAULT_LOCALE;
}

/** The locale for this browser, read from localStorage and `navigator.languages`. */
export function detectLocale(): Locale {
    return resolveLocale({
        stored: () => localStorage.getItem(LOCALE_STORAGE_KEY),
        languages: navigator.languages,
    });
}
