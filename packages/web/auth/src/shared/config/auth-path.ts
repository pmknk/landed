// The paths the auth feature sends a person to. The app's file routes declare the same paths
// (`createFileRoute('/sign-in')`, `/_authenticated/`), where TanStack Router checks them.
export const AuthPath = {
    /** The sign-in page (`/sign-in`). */
    SignIn: '/sign-in',
    /** "Create your account" (`/sign-up`). */
    SignUp: '/sign-up',
    /** The signed-in page, where a person lands when no return path was given (R7). */
    Landing: '/',
    /** Where a new account goes on: naming its workspace (`/onboarding/workspace`). */
    AfterSignUp: '/onboarding/workspace',
} as const;
export type AuthPath = (typeof AuthPath)[keyof typeof AuthPath];
