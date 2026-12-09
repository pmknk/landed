// The onboarding package's messages: the create-workspace screen, connecting a worker and the
// workspace home.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/onboarding.json';

export const ONBOARDING_NAMESPACE = 'onboarding';

export const onboardingMessages: MessageBundle = {
    namespace: ONBOARDING_NAMESPACE,
    messages: { en },
};
