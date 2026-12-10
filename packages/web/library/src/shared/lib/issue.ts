import { issueMessage } from '@landed/web-shell';
import type { z } from 'zod';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';

/** Field errors by the setting they are about (the first segment of each issue's path). */
export type FieldErrors = Partial<Record<string, string>>;

/** The message for one refusal of `field`, at `library:errors.<field>.<code>`. */
export function fieldMessage(field: string, code: string): string {
    return issueMessage(LIBRARY_NAMESPACE, { path: [field], code });
}

/** The first refusal of each setting, as a message. */
export function fieldErrorsOf(error: z.ZodError): FieldErrors {
    const errors: FieldErrors = {};
    for (const issue of error.issues) {
        const field = String(issue.path[0] ?? '');
        if (errors[field] === undefined) errors[field] = fieldMessage(field, issue.code);
    }
    return errors;
}
