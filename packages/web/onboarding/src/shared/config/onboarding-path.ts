// The paths onboarding sends a person to.
export const OnboardingPath = {
    /** The create-workspace screen. */
    CreateWorkspace: '/onboarding/workspace',
    /**
     * The workspace home, where onboarding ends for a person with a workspace: a new workspace
     * lands here, and connecting a worker starts from here.
     */
    WorkspaceHome: '/',
} as const;
export type OnboardingPath = (typeof OnboardingPath)[keyof typeof OnboardingPath];

/** The first segment of every onboarding page (`/onboarding/…`). */
export const ONBOARDING_SEGMENT = 'onboarding';
