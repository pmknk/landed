// @landed/web-onboarding: what the app's routes may import from the onboarding package.
export {
    CreateWorkspacePage,
    onboardingRedirect,
    type CreateWorkspacePageProps,
} from './pages/create-workspace';
export { ConnectWorkerPage, type ConnectWorkerPageProps } from './pages/connect-worker';
export { WorkspaceHomePage } from './pages/workspace-home';
export { WorkspaceFrame, type WorkspaceFrameProps } from './widgets/workspace-frame';
export {
    shownWorkspace,
    useShownWorkspace,
    type ShownWorkspace,
    type ShownWorkspaceSummary,
} from './entities/workspace';
export { OnboardingPath } from './shared/config/onboarding-path';
export { ONBOARDING_NAMESPACE, onboardingMessages } from './shared/i18n/onboarding-messages';
