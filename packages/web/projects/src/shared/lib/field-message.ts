import { issueMessage } from '@landed/web-shell';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';

/** The message for one refusal of `field`, at `projects:errors.<field>.<code>`. */
export function fieldMessage(field: string, code: string): string {
    return issueMessage(PROJECTS_NAMESPACE, { path: [field], code });
}
