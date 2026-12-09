// The create-workspace form's state: validated with the shared schema the API validates with
// (react-conventions §5), its refusals shown as `onboarding` messages (ADR 0007).
import { zodResolver } from '@hookform/resolvers/zod';
import { CreateWorkspaceInput } from '@landed/contracts';
import { issueMessage, type SchemaIssue } from '@landed/web-shell';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { ONBOARDING_NAMESPACE } from '../../../shared/i18n/onboarding-messages';

/** What the person types; the schema trims the name before it is sent. */
export type CreateWorkspaceFormValues = z.input<typeof CreateWorkspaceInput>;

export type CreateWorkspaceField = keyof CreateWorkspaceFormValues;

/** Whether an issue path's first part names one of the form's fields. */
export function isCreateWorkspaceField(
    name: PropertyKey | undefined,
): name is CreateWorkspaceField {
    return typeof name === 'string' && Object.hasOwn(CreateWorkspaceInput.shape, name);
}

/** The message at `onboarding:errors.<field>.<code>` in the current language. */
export function createWorkspaceIssueMessage(issue: SchemaIssue): string {
    return issueMessage(ONBOARDING_NAMESPACE, issue);
}

/** Starts with the suggested name; a failed check focuses the field. */
export function useCreateWorkspaceForm(suggestedName: string) {
    return useForm<CreateWorkspaceFormValues, unknown, CreateWorkspaceInput>({
        resolver: zodResolver(CreateWorkspaceInput),
        defaultValues: { name: suggestedName },
        shouldFocusError: true,
    });
}
