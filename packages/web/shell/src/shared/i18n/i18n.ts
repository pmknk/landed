// The app's one i18next instance (ADR 0007). Each package bundles its own namespace
// (`commonMessages`, `authMessages`…) and the app passes them all in, so no language loads
// over the network and nothing suspends.
import { createInstance, type i18n as I18n, type Resource } from 'i18next';
import { COMMON_NAMESPACE, commonMessages } from './common-messages';
import type { MessageBundle } from './message-bundle';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from './resolve-locale';

/** The namespace `t` reads when a key names none: skip link, live region, error texts. */
export const DEFAULT_NAMESPACE = COMMON_NAMESPACE;

/** The shell's own bundle first, then the given ones, each namespace once. */
function withCommon(bundles: readonly MessageBundle[]): MessageBundle[] {
    const byNamespace = new Map<string, MessageBundle>();
    for (const bundle of [commonMessages, ...bundles]) byNamespace.set(bundle.namespace, bundle);
    return [...byNamespace.values()];
}

/** `{ en: { common: {...}, auth: {...} } }` from the bundles. */
function resourcesOf(bundles: readonly MessageBundle[]): Resource {
    const resources: Resource = {};
    for (const locale of SUPPORTED_LOCALES) {
        resources[locale] = Object.fromEntries(
            bundles.map(({ namespace, messages }) => [namespace, messages[locale]]),
        );
    }
    return resources;
}

export const i18n: I18n = createInstance();

// <html lang> follows the language (WCAG 3.1.1). On mount it is the locale the pre-paint
// script already set, so the attribute never changes while the app starts.
i18n.on('languageChanged', (language) => {
    document.documentElement.setAttribute('lang', language);
});

/**
 * Starts i18n in `locale` with the shell's messages and the given bundles the first time;
 * after that it adds the bundles it does not have yet and only changes the language.
 */
export async function initI18n(
    locale: Locale,
    bundles: readonly MessageBundle[] = [],
): Promise<void> {
    const all = withCommon(bundles);
    if (i18n.isInitialized) {
        for (const { namespace, messages } of all) {
            if (i18n.hasResourceBundle(DEFAULT_LOCALE, namespace)) continue;
            for (const supported of SUPPORTED_LOCALES) {
                i18n.addResourceBundle(supported, namespace, messages[supported]);
            }
        }
        await i18n.changeLanguage(locale);
        return;
    }
    await i18n.init({
        resources: resourcesOf(all),
        lng: locale,
        fallbackLng: DEFAULT_LOCALE,
        supportedLngs: SUPPORTED_LOCALES,
        ns: all.map(({ namespace }) => namespace),
        defaultNS: DEFAULT_NAMESPACE,
        // React escapes what it renders.
        interpolation: { escapeValue: false },
    });
}
