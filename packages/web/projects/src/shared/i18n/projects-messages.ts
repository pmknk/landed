// The projects package's messages: the Projects page, the project page, the New project dialog,
// the "Your projects" navigation and the home's Projects panel.
import type { MessageBundle } from '@landed/web-shell';
import en from './locales/en/projects.json';

export const PROJECTS_NAMESPACE = 'projects';

export const projectsMessages: MessageBundle = {
    namespace: PROJECTS_NAMESPACE,
    messages: { en },
};
