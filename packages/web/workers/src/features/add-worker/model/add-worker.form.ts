// The add-worker form's state: validated with the shared schema the API validates with, its
// refusals shown as `workers` messages.
import { zodResolver } from '@hookform/resolvers/zod';
import { CreateWorkerInput } from '@landed/contracts';
import { issueMessage } from '@landed/web-shell';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

/** What the person types; the schema trims the name before it is sent. */
export type AddWorkerFormValues = z.input<typeof CreateWorkerInput>;

/** The message at `workers:errors.name.<code>` in the current language. */
export function workerNameMessage(code: string): string {
    return issueMessage(WORKERS_NAMESPACE, { path: ['name'], code });
}

/** Starts with `suggestedName`; a failed check focuses the field. */
export function useAddWorkerForm(suggestedName: string) {
    return useForm<AddWorkerFormValues, unknown, CreateWorkerInput>({
        resolver: zodResolver(CreateWorkerInput),
        defaultValues: { name: suggestedName },
        shouldFocusError: true,
    });
}
