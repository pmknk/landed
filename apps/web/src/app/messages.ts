// Every namespace the app speaks: each web package bundles its own messages (ADR 0007).
import { authMessages } from '@landed/web-auth';
import { onboardingMessages } from '@landed/web-onboarding';
import { commonMessages, type MessageBundle } from '@landed/web-shell';

export const APP_MESSAGES: readonly MessageBundle[] = [
    commonMessages,
    authMessages,
    onboardingMessages,
];
