// The assistant package's messages: the "Ask AI" button and panel, its suggestion cards, and
// the limits section of the workspace settings.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/assistant.json';

export const ASSISTANT_NAMESPACE = 'assistant';

export const assistantMessages: MessageBundle = {
    namespace: ASSISTANT_NAMESPACE,
    messages: { en },
};
