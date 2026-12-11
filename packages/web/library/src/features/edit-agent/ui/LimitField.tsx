import { Checkbox, Field, Input } from '@landed/design-system';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface LimitFieldProps {
    readonly label: string;
    /** The limit as typed; null for "No limit". */
    readonly value: string | null;
    /** What the field starts with when "No limit" is turned off and nothing was typed before. */
    readonly fallback: string;
    readonly error: string | undefined;
    readonly readOnly: boolean;
    readonly inputMode: 'numeric' | 'decimal';
    /** Shows the typed value with a `$` in front. */
    readonly dollars?: boolean;
    readonly className?: string;
    readonly onChange: (value: string | null) => void;
}

/**
 * One limit of an agent: its field, and a "No limit" checkbox under it. While "No limit" is
 * on, the field is disabled and empty; turned off again, it gets back what was typed last.
 */
export function LimitField({
    label,
    value,
    fallback,
    error,
    readOnly,
    inputMode,
    dollars = false,
    className,
    onChange,
}: LimitFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const lastTyped = useRef(value ?? fallback);
    const off = value === null;
    return (
        <div className={className}>
            <Field label={label} error={off ? undefined : error}>
                <Input
                    inputMode={inputMode}
                    value={off ? '' : dollars ? `$${value.replace(/^\$/, '')}` : value}
                    placeholder={off ? t('agent.noLimitValue') : undefined}
                    disabled={off}
                    readOnly={readOnly}
                    autoComplete="off"
                    onChange={(event) => {
                        const typed = dollars
                            ? event.target.value.replace(/^\$/, '')
                            : event.target.value;
                        lastTyped.current = typed;
                        onChange(typed);
                    }}
                />
            </Field>
            <Checkbox
                checked={off}
                disabled={readOnly}
                label={t('agent.noLimit')}
                aria-label={t('agent.noLimitFor', { limit: label })}
                onChange={(event) => onChange(event.target.checked ? null : lastTyped.current)}
            />
        </div>
    );
}
