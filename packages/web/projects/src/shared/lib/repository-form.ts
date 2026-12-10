// The repository form's state, for the New repository dialog and a repository's editor:
// validated with the shared schema the API validates with, its refusals shown as `projects`
// messages under `errors.repository`.
import { zodResolver } from '@hookform/resolvers/zod';
import {
    RepositoryErrorCode,
    RepositoryInUseBody,
    RepositorySettings,
    type RepositoryUse,
} from '@landed/contracts';
import { ApiError } from '@landed/web-shell';
import { useForm, type FieldErrors, type UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import { fieldMessage } from './field-message';

/** What the person types; the schema trims every text before it is sent. */
export type RepositoryFormValues = z.input<typeof RepositorySettings>;

/** A repository form, as its fields take it. */
export type RepositoryForm = UseFormReturn<RepositoryFormValues, unknown, RepositorySettings>;

/** A repository's own fields, as the form edits them. */
export type RepositoryField = 'key' | 'name' | 'mainBranch' | 'remoteUrl';

/** Starts with `defaults`; a failed check focuses the first field it refused. */
export function useRepositoryForm(defaults: RepositoryFormValues): RepositoryForm {
    return useForm<RepositoryFormValues, unknown, RepositorySettings>({
        resolver: zodResolver(RepositorySettings),
        defaultValues: defaults,
        shouldFocusError: true,
    });
}

/** The message of a field's refusal, from the schema or from the API. */
export function repositoryFieldError(
    errors: FieldErrors<RepositoryFormValues>,
    field: RepositoryField,
): string | undefined {
    const error = errors[field];
    if (!error) return undefined;
    return typeof error.message === 'string' && error.message !== ''
        ? error.message
        : fieldMessage(`repository.${field}`, String(error.type));
}

/** The message of a refusal of one location's folder, from the schema. */
export function locationFolderError(
    errors: FieldErrors<RepositoryFormValues>,
    index: number,
): string | undefined {
    const error = errors.locations?.[index]?.folder;
    if (!error) return undefined;
    return fieldMessage('repository.folder', String(error.type));
}

/** The message of a refusal of the locations as a list: too many, or a worker twice. */
export function locationsError(errors: FieldErrors<RepositoryFormValues>): string | undefined {
    const list = errors.locations;
    if (!list) return undefined;
    if (typeof list.message === 'string' && list.message !== '') return list.message;
    const type = list.root?.type ?? list.type;
    return typeof type === 'string' && type !== ''
        ? fieldMessage('repository.locations', type)
        : undefined;
}

/** What uses a repository a refused delete or key rename names; undefined for other failures. */
export function repositoryInUseOf(error: unknown): readonly RepositoryUse[] | undefined {
    if (!(error instanceof ApiError) || error.code !== RepositoryErrorCode.enum.RepositoryInUse) {
        return undefined;
    }
    return RepositoryInUseBody.safeParse(error.body).data?.uses ?? [];
}

/**
 * The field an API refusal is about, with its message: a key another repository has, or a
 * worker the workspace no longer has. Undefined for any other failure.
 */
export function apiRepositoryError(
    error: unknown,
): { readonly field: 'key' | 'locations'; readonly message: string } | undefined {
    if (!(error instanceof ApiError)) return undefined;
    if (error.code === RepositoryErrorCode.enum.RepositoryKeyTaken) {
        return { field: 'key', message: fieldMessage('repository.key', 'taken') };
    }
    if (error.code === RepositoryErrorCode.enum.UnknownWorker) {
        return { field: 'locations', message: fieldMessage('repository.locations', 'unknown') };
    }
    return undefined;
}

/** "Pipeline · Build (thrive)", "Project · Hortus": one use, for a list a person reads. */
export function repositoryUseText(use: RepositoryUse): string {
    return use.nodeTitle === null ? use.ownerName : `${use.ownerName} · ${use.nodeTitle}`;
}
