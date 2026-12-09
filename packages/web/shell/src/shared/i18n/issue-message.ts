// Shared schemas emit zod issue codes and paths, never text (ADR 0007): this turns one into a
// message in the current language.
import { DEFAULT_NAMESPACE, i18n } from './i18n';

/** One issue of a shared zod schema: where and why, never text. */
export interface SchemaIssue {
    readonly path: readonly PropertyKey[];
    readonly code: string;
}

/** Shown when a namespace has no message for an issue, so a person never sees a raw key. */
const FALLBACK_KEY = 'issueFallback';

/**
 * The message at `<namespace>:errors.<path>.<code>`, or a common fallback when there is none;
 * `values` fill the message's placeholders, e.g. a schema's limit.
 */
export function issueMessage(
    namespace: string,
    { path, code }: SchemaIssue,
    values?: Readonly<Record<string, unknown>>,
): string {
    const key = `errors.${path.map(String).join('.')}.${code}`;
    if (i18n.exists(key, { ns: namespace })) return i18n.t(key, { ...values, ns: namespace });
    return i18n.t(FALLBACK_KEY, { ns: DEFAULT_NAMESPACE });
}
