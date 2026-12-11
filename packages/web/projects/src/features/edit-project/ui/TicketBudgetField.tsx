import { Field, Input, Switch } from '@landed/design-system';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';

/** The amount a cap starts with when it is turned on, in US dollars. */
const DEFAULT_TICKET_BUDGET_USD = 10;

export interface TicketBudgetFieldProps {
    /** The cap in US dollars, NaN while what is typed is not a number; null when it is off. */
    readonly value: number | null | undefined;
    readonly error: string | undefined;
    readonly disabled: boolean;
    readonly onChange: (value: number | null) => void;
}

/**
 * "Max spend per ticket": a switch, off by default, and the amount in US dollars while it is
 * on. The amount is kept as typed; a text that is not a number is NaN, which the schema refuses.
 */
export function TicketBudgetField({ value, error, disabled, onChange }: TicketBudgetFieldProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const switchId = useId();
    const helpId = useId();
    const on = value !== null && value !== undefined;
    const [typed, setTyped] = useState(
        on && Number.isFinite(value) ? value.toFixed(2) : DEFAULT_TICKET_BUDGET_USD.toFixed(2),
    );
    const lastTyped = useRef(typed);
    const numberOf = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
                <Switch
                    id={switchId}
                    className="mt-0.5"
                    checked={on}
                    disabled={disabled}
                    aria-describedby={helpId}
                    onChange={(event) =>
                        onChange(event.target.checked ? numberOf(lastTyped.current) : null)
                    }
                />
                <div className="flex flex-col">
                    <label htmlFor={switchId} className="font-medium">
                        {t('settings.ticketBudget')}
                    </label>
                    <p id={helpId} className="text-small text-muted-foreground">
                        {t('settings.ticketBudgetHelp')}
                    </p>
                </div>
            </div>
            {on && (
                <Field
                    label={t('settings.ticketBudgetAmount')}
                    error={error}
                    className="ml-11 w-36"
                >
                    <Input
                        inputMode="decimal"
                        autoComplete="off"
                        value={`$${typed}`}
                        disabled={disabled}
                        onChange={(event) => {
                            const text = event.target.value.replace(/^\$/, '');
                            setTyped(text);
                            lastTyped.current = text;
                            onChange(numberOf(text));
                        }}
                    />
                </Field>
            )}
        </div>
    );
}
