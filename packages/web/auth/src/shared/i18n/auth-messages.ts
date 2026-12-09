// The auth feature's messages: the sign-in and sign-up pages, their forms, refusals and the
// product aside.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/auth.json';

export const AUTH_NAMESPACE = 'auth';

export const authMessages: MessageBundle = {
    namespace: AUTH_NAMESPACE,
    messages: { en },
};
