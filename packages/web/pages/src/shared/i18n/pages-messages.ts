// The pages package's messages: pages, their sources, placements and approvals.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/pages.json';

export const PAGES_NAMESPACE = 'pages';

export const pagesMessages: MessageBundle = {
    namespace: PAGES_NAMESPACE,
    messages: { en },
};
