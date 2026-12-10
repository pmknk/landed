// The project form's state, for the New project dialog and the project's Settings: validated
// with the shared schema the API validates with, its refusals shown as `projects` messages.
import { zodResolver } from '@hookform/resolvers/zod';
import { ProjectErrorCode, ProjectSettings } from '@landed/contracts';
import { ApiError } from '@landed/web-shell';
import { useForm, type FieldErrors } from 'react-hook-form';
import type { z } from 'zod';
import { fieldMessage } from './field-message';

/** What the person types; the schema trims every text before it is sent. */
export type ProjectFormValues = z.input<typeof ProjectSettings>;

/** The settings a project form edits, in the order it shows them. */
export type ProjectField = keyof ProjectFormValues;

/** Starts with `defaults`; a failed check focuses the first field it refused. */
export function useProjectForm(defaults: ProjectFormValues) {
    return useForm<ProjectFormValues, unknown, ProjectSettings>({
        resolver: zodResolver(ProjectSettings),
        defaultValues: defaults,
        shouldFocusError: true,
    });
}

/** The message of a field's refusal, from the schema or from the API. */
export function fieldErrorOf(
    errors: FieldErrors<ProjectFormValues>,
    field: ProjectField,
): string | undefined {
    const error = errors[field];
    if (!error) return undefined;
    return typeof error.message === 'string' && error.message !== ''
        ? error.message
        : fieldMessage(field, String(error.type));
}

/**
 * The field an API refusal is about, with its message: a key another project has, or a
 * repository the workspace no longer has. Undefined for any other failure.
 */
export function apiFieldError(
    error: unknown,
): { readonly field: ProjectField; readonly message: string } | undefined {
    if (!(error instanceof ApiError)) return undefined;
    if (error.code === ProjectErrorCode.enum.ProjectKeyTaken) {
        return { field: 'key', message: fieldMessage('key', 'taken') };
    }
    if (error.code === ProjectErrorCode.enum.UnknownRepository) {
        return { field: 'repositoryIds', message: fieldMessage('repositoryIds', 'unknown') };
    }
    return undefined;
}
