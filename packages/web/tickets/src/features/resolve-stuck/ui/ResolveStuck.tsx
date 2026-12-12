import { InboxErrorCode, type InboxItem } from '@landed/contracts';
import { Button, SegmentedControl } from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Play } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { dataOf, missingFieldsOf, OutputFields } from '../../../shared/ui/OutputFields';
import { CHOICE_CARD } from '../../../shared/ui/text-styles';
import { useActOnInboxItem } from '../api/act.mutation';
import { ResolveBudget } from './ResolveBudget';
import { ResolveMerge } from './ResolveMerge';

export interface ResolveStuckProps {
    readonly workspaceId: string;
    /** An open stuck item. */
    readonly item: InboxItem;
    /** Once a person decided. */
    readonly onResolved?: () => void;
}

type Choice = 'retry' | 'continue';

/**
 * "What now?" for a stuck ticket: one more try at its block, or continue along one of the
 * block's outputs (with that output's fields, past any loop limit); or stop the ticket. A
 * ticket that reached its max spend gets its own choices (`ResolveBudget`).
 */
export function ResolveStuck(props: ResolveStuckProps) {
    if (props.item.reason?.code === 'ticketBudget') return <ResolveBudget {...props} />;
    if (props.item.reason?.code === 'mergeConflict') return <ResolveMerge {...props} />;
    return <ResolveRun {...props} />;
}

function ResolveRun({ workspaceId, item, onResolved }: ResolveStuckProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const legendId = useId();
    const act = useActOnInboxItem(workspaceId, item.id);
    const [choice, setChoice] = useState<Choice>('retry');
    const [output, setOutput] = useState<string>(item.outputs[0]?.key ?? '');
    const [values, setValues] = useState<Record<string, string>>({});
    const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
    const [problem, setProblem] = useState<string | null>(null);
    const chosen = item.outputs.find(({ key }) => key === output);

    async function run(input: Parameters<typeof act.mutateAsync>[0]): Promise<void> {
        if (act.isPending) return;
        setProblem(null);
        try {
            await act.mutateAsync(input);
            announce(t(`stuck.${input.action}Done`, { key: item.ticketKey }), {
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
        if (choice === 'retry') {
            void run({ action: 'retry' });
            return;
        }
        if (chosen === undefined) return;
        const empty = missingFieldsOf(chosen, values);
        setMissing(empty);
        if (empty.size > 0) return;
        void run({ action: 'continue', output: chosen.key, data: dataOf(chosen, values) });
    }

    const pending = (action: string) => act.isPending && act.variables?.action === action;
    const name = `${item.id}-what-now`;

    return (
        <form noValidate onSubmit={decide} className="flex flex-col gap-4">
            <fieldset aria-labelledby={legendId} className="flex flex-col gap-2.5">
                <legend id={legendId} className="mb-2.5 text-h3">
                    {t('stuck.whatNow')}
                </legend>
                <label className={CHOICE_CARD}>
                    <input
                        type="radio"
                        name={name}
                        checked={choice === 'retry'}
                        onChange={() => setChoice('retry')}
                        className="mt-1 accent-[var(--indicator)]"
                    />
                    <span className="flex flex-col">
                        <span className="font-medium text-foreground">
                            {t('stuck.retry', { node: item.nodeTitle })}
                        </span>
                        <span className="text-small text-text-2">{t('stuck.retryHint')}</span>
                    </span>
                </label>
                {item.outputs.length > 0 && (
                    <div className={`${CHOICE_CARD} flex-col`}>
                        <label className="flex cursor-pointer gap-3">
                            <input
                                type="radio"
                                name={name}
                                checked={choice === 'continue'}
                                onChange={() => setChoice('continue')}
                                className="mt-1 accent-[var(--indicator)]"
                            />
                            <span className="flex flex-col">
                                <span className="font-medium text-foreground">
                                    {t('stuck.pickOutput', { node: item.nodeTitle })}
                                </span>
                                <span className="text-small text-text-2">
                                    {t('stuck.pickOutputHint')}
                                </span>
                            </span>
                        </label>
                        {choice === 'continue' && (
                            <div className="flex flex-col gap-3 pl-7">
                                <SegmentedControl
                                    legend={t('stuck.output')}
                                    legendHidden
                                    options={item.outputs.map(({ key, label }) => ({
                                        value: key,
                                        label,
                                    }))}
                                    value={output}
                                    onValueChange={(value) => {
                                        setOutput(value);
                                        setMissing(new Set());
                                    }}
                                />
                                {chosen && (
                                    <OutputFields
                                        output={chosen}
                                        values={values}
                                        missing={missing}
                                        onChange={(field, value) =>
                                            setValues((current) => ({ ...current, [field]: value }))
                                        }
                                    />
                                )}
                            </div>
                        )}
                    </div>
                )}
            </fieldset>
            {problem !== null && (
                <p role="alert" className="text-small text-err-text">
                    {problem}
                </p>
            )}
            <div className="flex flex-wrap gap-2">
                <Button
                    type="submit"
                    loading={pending('retry') || pending('continue')}
                    loadingLabel=""
                >
                    <Play aria-hidden="true" />
                    {t('stuck.continueTicket')}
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
