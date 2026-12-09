// @landed/web-workspace: what the app's routes may import from the workspace package — the
// workspace frame and the workspace's own pages: its home, Projects and its settings.
export { WorkspaceFrame, type WorkspaceFrameProps } from './widgets/workspace-frame';
export { WorkspaceHomePage, type WorkspaceHomePageProps } from './pages/workspace-home';
export { ProjectsPage } from './pages/projects';
export { WorkspaceSettingsPage } from './pages/workspace-settings';
export { WORKSPACE_NAMESPACE, workspaceMessages } from './shared/i18n/workspace-messages';
