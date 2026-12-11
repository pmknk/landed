import { InboxErrorCode, TicketBudgetUsd, type InboxItem } from '@landed/contracts';
import { Button, Field, Input } from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Play } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { usd } from '../../../shared/lib/time';
import { CHOICE_CARD } from '../../../shared/ui/text-styles';
import { useActOnInboxItem } from '../api/act.mutation';

export interface ResolveBudgetProps {
    readonly workspaceId: string;
    /** An open item of a ticket stuck on its max spend (`ticketBudget`). */
    readonly item: InboxItem;
    readonly onResolved?: () => void;
}

type Choice = 'raiseBudget' | 'continueOnce';

/** Dollars rounded to the cent, at least one cent. */
const cents = (value: number): number => Math.max(0.01, Math.round(value * 100) / 100);

/**
 * "What now?" for a ticket that reached its max spend: raise the limit by an amount (+50%,
 * +100% or typed) and continue, continue once without changing it, or stop the ticket.
 */
export function ResolveBudget({ workspaceId, item, onResolved }: ResolveBudgetProps) {
    const { t, i18n } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const legendId = useId();
    const amountHintId = useId();
    const act = useActOnInboxItem(workspaceId, item.id);
    const budget = item.reason?.budgetUsd ?? 0;
    const spent = item.reason?.spentUsd ?? 0;
    const half = cents(budget * 0.5);
    const all = cents(budget);
    const [choice, setChoice] = useState<Choice>('raiseBudget');
    const [typed, setTyped] = useState(half.toFixed(2));
    const [invalid, setInvalid] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const parsed = TicketBudgetUsd.safeParse(Number(typed.replace(/^\$/, '').trim() || 'x'));
    const amount = parsed.success ? parsed.data : null;
    const node = item.reason?.nodeTitle ?? item.nodeTitle;
    const money = (value: number) => usd(value, i18n.language);
    const name = `${item.id}-budget`;

    async function run(input: Parameters<typeof act.mutateAsync>[0]): Promise<void> {
        if (act.isPending) return;
        setProblem(null);
        try {
            await act.mutateAsync(input);
            announce(t(`budget.${input.action}Done`, { key: item.ticketKey }), {
                snackbar: 'ok',
            });
            onResolved?.();
        } catch (error) {
            const code = error instanceof ApiError ? error.code : undefined;
            setProblem(
                code === InboxErrorCode.enum.InboxItemClosed
                    ? t('stuck.closed')
                    : t('stuck.failed'),
            );
        }
    }

    function decide(event: FormEvent<HTMLFormElement>): void {
        event.preventDefault();
        if (choice === 'continueOnce') {
            void run({ action: 'continueOnce' });
            return;
        }
        if (amount === null) {
            setInvalid(true);
            return;
        }
        void run({ action: 'raiseBudget', amountUsd: amount });
    }

    const pending = (action: string) => act.isPending && act.variables?.action === action;
    const quick = [
        { value: half, label: t('budget.plusHalf', { amount: money(half) }) },
        { value: all, label: t('budget.plusAll', { amount: money(all) }) },
    ];

    return (
        <form noValidate onSubmit={decide} className="flex flex-col gap-4">
            <fieldset aria-labelledby={legendId} className="flex flex-col gap-2.5">
                <legend id={legendId} className="mb-2.5 text-h3">
                    {t('budget.whatNow')}
                </legend>
                <div className={`${CHOICE_CARD} flex-col`}>
                    <label className="flex cursor-pointer gap-3">
                        <input
                            type="radio"
                            name={name}
                            checked={choice === 'raiseBudget'}
                            onChange={() => setChoice('raiseBudget')}
                            className="mt-1 accent-[var(--indicator)]"
                        />
                        <span className="flex flex-col">
                            <span className="font-medium text-foreground">{t('budget.raise')}</span>
                            <span id={amountHintId} className="text-small text-text-2">
                                {t('budget.raiseHint', {
                                    budget: money(budget + (amount ?? 0)),
                                    node,
                                })}
                            </span>
                        </span>
                    </label>
                    {choice === 'raiseBudget' && (
                        <div className="flex flex-wrap items-end gap-3 pl-7">
                            <div
                                role="group"
                                aria-label={t('budget.raiseQuick')}
                                className="flex flex-wrap gap-2"
                            >
                                {quick.map((option) => (
                                    <Button
                                        key={option.label}
                                        type="button"
                                        variant="secondary"
                                        aria-pressed={amount === option.value}
                                        className={
                                            amount === option.value
                                                ? 'border-primary text-primary shadow-[inset_0_0_0_1px_var(--primary)]'
                                                : undefined
                                        }
                                        onClick={() => {
                                            setTyped(option.value.toFixed(2));
                                            setInvalid(false);
                                        }}
                                    >
                                        {option.label}
                                    </Button>
                                ))}
                            </div>
                            <Field
                                label={t('budget.amount')}
                                error={invalid ? t('budget.amountInvalid') : undefined}
                                className="w-36"
                            >
                                <Input
                                    inputMode="decimal"
                                    autoComplete="off"
                                    value={`$${typed.replace(/^\$/, '')}`}
                                    aria-describedby={amountHintId}
                                    onChange={(event) => {
                                        setTyped(event.target.value.replace(/^\$/, ''));
                                        setInvalid(false);
                                    }}
                                />
                            </Field>
                        </div>
                    )}
                </div>
                <label className={CHOICE_CARD}>
                    <input
                        type="radio"
                        name={name}
                        checked={choice === 'continueOnce'}
                        onChange={() => setChoice('continueOnce')}
                        className="mt-1 accent-[var(--indicator)]"
                    />
                    <span className="flex flex-col">
                        <span className="font-medium text-foreground">
                            {t('budget.continueOnce')}
                        </span>
                        <span className="text-small text-text-2">
                            {t('budget.continueOnceHint', { node, spent: money(spent) })}
                        </span>
                    </span>
                </label>
            </fieldset>
            {problem !== null && (
                <p role="alert" className="text-small text-err-text">
                    {problem}
                </p>
            )}
            <div className="flex flex-wrap gap-2">
                <Button
                    type="submit"
                    loading={pending('raiseBudget') || pending('continueOnce')}
                    loadingLabel=""
                >
                    <Play aria-hidden="true" />
                    {choice === 'raiseBudget' && amount !== null
                        ? t('budget.raiseSubmit', { amount: money(amount) })
                        : t('stuck.continueTicket')}
                </Button>
                <Button
                    type="button"
                    variant="secondary"
                    loading={pending('stop')}
                    loadingLabel=""
                    onClick={() => void run({ action: 'stop' })}
                >
                    {t('actions.stop')}
                </Button>
            </div>
        </form>
    );
}
