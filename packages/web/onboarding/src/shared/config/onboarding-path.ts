// The paths onboarding sends a person to.
export const OnboardingPath = {
    /** The create-workspace screen. */
    CreateWorkspace: '/onboarding/workspace',
    /** The connect-a-worker step, right after a workspace is created; never forced. */
    ConnectWorker: '/onboarding/worker',
    /** The workspace home, where onboarding ends for a person with a workspace. */
    WorkspaceHome: '/',
} as const;
export type OnboardingPath = (typeof OnboardingPath)[keyof typeof OnboardingPath];

/** The first segment of every onboarding page (`/onboarding/…`). */
export const ONBOARDING_SEGMENT = 'onboarding';
