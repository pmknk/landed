import { InboxErrorCode, type InboxItem } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Play } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { CHOICE_CARD } from '../../../shared/ui/text-styles';
import { useActOnInboxItem } from '../api/act.mutation';

export interface ResolveMergeProps {
    readonly workspaceId: string;
    /** An open item of a ticket stuck on a sub-ticket's merge conflict (`mergeConflict`). */
    readonly item: InboxItem;
    readonly onResolved?: () => void;
}

type Choice = 'retry' | 'skipSubTicket';

/**
 * "What now?" for a ticket whose sub-ticket's branch conflicts with its own: the conflicting
 * files, then retry the merge (after fixing the branches by hand), merge the others without
 * that sub-ticket, or stop the ticket.
 */
export function ResolveMerge({ workspaceId, item, onResolved }: ResolveMergeProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const legendId = useId();
    const filesId = useId();
    const act = useActOnInboxItem(workspaceId, item.id);
    const [choice, setChoice] = useState<Choice>('retry');
    const [problem, setProblem] = useState<string | null>(null);
    const subTicket = item.reason?.subTicket ?? '';
    const files = item.reason?.files ?? [];
    const name = `${item.id}-merge`;

    async function run(input: Parameters<typeof act.mutateAsync>[0]): Promise<void> {
        if (act.isPending) return;
        setProblem(null);
        try {
            await act.mutateAsync(input);
            announce(t(`merge.${input.action}Done`, { key: item.ticketKey, subTicket }), {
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
        void run(choice === 'retry' ? { action: 'retry' } : { action: 'skipSubTicket', subTicket });
    }

    const pending = (action: string) => act.isPending && act.variables?.action === action;

    return (
        <form noValidate onSubmit={decide} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
                <p id={filesId} className="text-small text-text-2">
                    {t('merge.files', {
                        count: files.length,
                        subTicket,
                        repo: item.reason?.repo ?? '',
                    })}
                </p>
                <ul
                    aria-labelledby={filesId}
                    className="flex flex-col gap-0.5 rounded-box border border-line bg-surface px-3 py-2 font-mono text-small"
                >
                    {files.map((file) => (
                        <li key={file}>{file}</li>
                    ))}
                </ul>
            </div>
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
                        <span className="font-medium text-foreground">{t('merge.retry')}</span>
                        <span className="text-small text-text-2">{t('merge.retryHint')}</span>
                    </span>
                </label>
                <label className={CHOICE_CARD}>
                    <input
                        type="radio"
                        name={name}
                        checked={choice === 'skipSubTicket'}
                        onChange={() => setChoice('skipSubTicket')}
                        className="mt-1 accent-[var(--indicator)]"
                    />
                    <span className="flex flex-col">
                        <span className="font-medium text-foreground">
                            {t('merge.skip', { subTicket })}
                        </span>
                        <span className="text-small text-text-2">
                            {t('merge.skipHint', { subTicket })}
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
                    loading={pending('retry') || pending('skipSubTicket')}
                    loadingLabel=""
                >
                    <Play aria-hidden="true" />
                    {choice === 'retry' ? t('merge.retry') : t('merge.skip', { subTicket })}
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
