// The rename form's state: validated with the shared schema the API validates with, its
// refusals shown as `workspace` messages.
import { zodResolver } from '@hookform/resolvers/zod';
import { RenameWorkspaceInput } from '@landed/contracts';
import { issueMessage } from '@landed/web-shell';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { WORKSPACE_NAMESPACE } from '../../../shared/i18n/workspace-messages';

/** What the person types; the schema trims the name before it is sent. */
export type RenameWorkspaceFormValues = z.input<typeof RenameWorkspaceInput>;

/** The message at `workspace:errors.name.<code>` in the current language. */
export function workspaceNameMessage(code: string): string {
    return issueMessage(WORKSPACE_NAMESPACE, { path: ['name'], code });
}

/** Starts with the workspace's name; a failed check focuses the field. */
export function useRenameWorkspaceForm(name: string) {
    return useForm<RenameWorkspaceFormValues, unknown, RenameWorkspaceInput>({
        resolver: zodResolver(RenameWorkspaceInput),
        defaultValues: { name },
        shouldFocusError: true,
    });
}
