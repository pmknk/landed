// The workers package's messages: the Workers page, adding a worker, replacing its token,
// deleting it, and the workers on the workspace home.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/workers.json';

export const WORKERS_NAMESPACE = 'workers';

export const workersMessages: MessageBundle = {
    namespace: WORKERS_NAMESPACE,
    messages: { en },
};
