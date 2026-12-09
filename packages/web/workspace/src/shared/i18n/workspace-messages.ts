// The workspace package's messages: the workspace frame's role names, the workspace home, the
// Projects page and the workspace settings.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/workspace.json';

export const WORKSPACE_NAMESPACE = 'workspace';

export const workspaceMessages: MessageBundle = {
    namespace: WORKSPACE_NAMESPACE,
    messages: { en },
};
