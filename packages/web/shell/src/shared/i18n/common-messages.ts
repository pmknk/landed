// The shell's own messages: skip link, live region, pending, error and not-found texts.
import en from './locales/en/common.json';
import type { MessageBundle } from './message-bundle';

/** The namespace `t` reads when a key names none. */
export const COMMON_NAMESPACE = 'common';

export const commonMessages: MessageBundle = {
    namespace: COMMON_NAMESPACE,
    messages: { en },
};
