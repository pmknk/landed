import { MAX_WORKSPACE_NAME_LENGTH } from '@landed/contracts';
import type { TFunction } from 'i18next';
import { PUBLIC_EMAIL_PROVIDERS } from '../config/public-email-providers';

/** The messages of a suggestion, in the `onboarding` namespace. */
const SuggestionKey = {
    /** "<name>'s workspace", with `{{name}}`. */
    Personal: 'suggestion.personal',
    /** "My workspace", when there is no name to use. */
    Fallback: 'suggestion.fallback',
} as const;

/** A domain label in punycode: no word a person would recognise as a name. */
const PUNYCODE_PREFIX = 'xn--';

export interface SuggestionSource {
    /** The signed-in user's email, lower-cased (`EmailAddress`). */
    readonly email: string;
    /** The user's name; may be empty. */
    readonly name: string;
}

const capitalised = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

/** `text` cut to at most `room` UTF-16 code units, never inside a surrogate pair, trimmed. */
function shortened(text: string, room: number): string {
    if (text.length <= room) return text;
    const cut = isHighSurrogate(text.charCodeAt(room - 1)) ? room - 1 : room;
    return text.slice(0, cut).trimEnd();
}

/** The company word of the email's domain, or nothing when the domain names no company. */
function companyOf(email: string): string | null {
    const domain = email.slice(email.lastIndexOf('@') + 1);
    const [label = ''] = domain.split('.');
    if (PUBLIC_EMAIL_PROVIDERS.includes(domain)) return null;
    if (label === '' || label.startsWith(PUNYCODE_PREFIX)) return null;
    // `hopper-labs` → "Hopper Labs": hyphens and underscores separate words.
    return label.split(/[-_]+/).filter(Boolean).map(capitalised).join(' ') || null;
}

/**
 * The workspace name the create screen starts with (TRD R3): the first label of the email
 * domain, capitalised (`anna@northlight.pl` → "Northlight"); at a public email provider, or a
 * domain that is no word, the user's name in the personal template ("Jan Kowalski's
 * workspace"), or "My workspace" without a name. `t` is the `onboarding` namespace's, so the
 * words are in the page's language. Always a valid workspace name: trimmed, 1 to 100
 * characters; a long name is shortened, never the template.
 */
export function suggestWorkspaceName({ email, name }: SuggestionSource, t: TFunction): string {
    const company = companyOf(email);
    if (company !== null) return shortened(company, MAX_WORKSPACE_NAME_LENGTH);
    const person = name.trim();
    if (person === '') return t(SuggestionKey.Fallback);
    const room = MAX_WORKSPACE_NAME_LENGTH - t(SuggestionKey.Personal, { name: '' }).length;
    return t(SuggestionKey.Personal, { name: shortened(person, room) });
}
