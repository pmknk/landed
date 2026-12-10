import type { TicketNodeOutput } from '@landed/contracts';
import { Field } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../i18n/tickets-messages';
import { TEXTAREA } from './text-styles';

export interface OutputFieldsProps {
    readonly output: TicketNodeOutput;
    readonly values: Readonly<Record<string, string>>;
    readonly onChange: (field: string, value: string) => void;
    /** The fields left empty after a try to send, marked as such. */
    readonly missing: ReadonlySet<string>;
}

/** The fields an output hands on, one text box each, every one needed. */
export function OutputFields({ output, values, onChange, missing }: OutputFieldsProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    if (output.fields.length === 0) return null;
    return (
        <div className="flex flex-col gap-3">
            {output.fields.map((field) => (
                <Field
                    key={field}
                    label={<span className="font-mono text-mono">{field}</span>}
                    error={missing.has(field) ? t('answer.fieldNeeded') : undefined}
                >
                    <textarea
                        rows={2}
                        className={TEXTAREA}
                        value={values[field] ?? ''}
                        onChange={(event) => onChange(field, event.target.value)}
                    />
                </Field>
            ))}
        </div>
    );
}

/** The fields of `output` that are still empty. */
export const missingFieldsOf = (
    output: TicketNodeOutput,
    values: Readonly<Record<string, string>>,
): Set<string> => new Set(output.fields.filter((field) => (values[field] ?? '').trim() === ''));

/** The values of `output`'s fields, trimmed, and only those. */
export const dataOf = (
    output: TicketNodeOutput,
    values: Readonly<Record<string, string>>,
): Record<string, string> =>
    Object.fromEntries(output.fields.map((field) => [field, (values[field] ?? '').trim()]));
