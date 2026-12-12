// Every namespace the app speaks: each web package bundles its own messages (ADR 0007).
import { assistantMessages } from '@landed/web-assistant';
import { authMessages } from '@landed/web-auth';
import { libraryMessages } from '@landed/web-library';
import { onboardingMessages } from '@landed/web-onboarding';
import { pagesMessages } from '@landed/web-pages';
import { pipelineMessages } from '@landed/web-pipeline';
import { projectsMessages } from '@landed/web-projects';
import { commonMessages, type MessageBundle } from '@landed/web-shell';
import { ticketsMessages } from '@landed/web-tickets';
import { usageMessages } from '@landed/web-usage';
import { workersMessages } from '@landed/web-workers';
import { workspaceMessages } from '@landed/web-workspace';

export const APP_MESSAGES: readonly MessageBundle[] = [
    commonMessages,
    authMessages,
    onboardingMessages,
    workspaceMessages,
    workersMessages,
    libraryMessages,
    projectsMessages,
    pipelineMessages,
    ticketsMessages,
    assistantMessages,
    usageMessages,
    pagesMessages,
];
