// A package's messages (ADR 0007): one i18next namespace in every supported locale, bundled
// from static JSON imports, so no language loads over the network and nothing suspends.
import type { ResourceKey } from 'i18next';
import type { Locale } from './resolve-locale';

export interface MessageBundle {
    /** The i18next namespace, e.g. `common`; one package owns each. */
    readonly namespace: string;
    /** The namespace's messages in each supported locale, from `src/shared/i18n/locales/<locale>/`. */
    readonly messages: { readonly [locale in Locale]: ResourceKey };
}
