import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { TestResult, TicketTests } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { COMMON_NAMESPACE, LoadFailed, useAnnounce, useApiClient } from '@landed/web-shell';
import { Check, FilePlus2, FilePen, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { RESULT_DOT, TestResultCard, testQueries, useTestMutations } from '../../../entities/test';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { TextDiff } from '../../../shared/ui/TextDiff';

/** How often the ticket's tests are read again while the tab is open. */
const REFRESH_MS = 5_000;

/** The ticket's tests, read again every few seconds (results land while steps run). */
export function useTicketTests(workspaceId: string, ticketId: string) {
    const api = useApiClient();
    return useQuery({
        ...testQueries.ticket(api, workspaceId, ticketId),
        refetchInterval: REFRESH_MS,
    });
}

/** The Tests tab's count: results of the latest run per test and environment, and changes waiting. */
export function ticketTestsCount(tests: TicketTests | undefined): number {
    if (tests === undefined) return 0;
    return latestResults(tests.results).length + tests.drafts.length + tests.revisions.length;
}

/** The latest result per test and environment, failures first. */
function latestResults(results: readonly TestResult[]): TestResult[] {
    const seen = new Map<string, TestResult>();
    for (const result of results) {
        const key = `${result.testKey.toLowerCase()}@${result.environment}`;
        if (!seen.has(key)) seen.set(key, result);
    }
    const order = { failed: 0, blocked: 1, not_confirmed: 2, skipped: 3, passed: 4 } as const;
    return [...seen.values()].sort(
        (a, b) => order[a.status] - order[b.status] || a.testKey.localeCompare(b.testKey),
    );
}

export interface TicketTestsPanelProps {
    readonly workspaceId: string;
    readonly ticketId: string;
}

/**
 * A ticket's Tests tab: the latest result of every test its steps ran, grouped by environment —
 * status, why it was picked, script or agent, the evidence with screenshots, the verdict of a
 * failure — then "Test changes": the tests its agents wrote (drafts) and their changes of
 * existing tests (pending revisions, as a diff), each with Accept and Reject.
 */
export function TicketTestsPanel({ workspaceId, ticketId }: TicketTestsPanelProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const tests = useTicketTests(workspaceId, ticketId);
    const [now] = useState(() => Date.now());
    if (tests.isError) return <LoadFailed onRetry={() => void tests.refetch()} />;
    if (!tests.data) {
        return (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-24 rounded-box" />
                <span aria-hidden="true" className="m-skel h-24 rounded-box" />
            </div>
        );
    }
    const latest = latestResults(tests.data.results);
    const environments = [...new Set(latest.map(({ environment }) => environment))].sort();
    const changes = tests.data.drafts.length + tests.data.revisions.length;
    return (
        <div className="flex flex-col gap-7">
            <section aria-labelledby="ticket-test-results" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h2 id="ticket-test-results" className="text-h3">
                        {t('tests.ticket.results')}
                    </h2>
                    <Summary results={latest} />
                </div>
                {latest.length === 0 ? (
                    <p className="rounded-panel border border-dashed border-line-3 px-6 py-8 text-center text-small text-muted-foreground">
                        {t('tests.ticket.noResults')}
                    </p>
                ) : (
                    environments.map((environment) => {
                        const own = latest.filter((result) => result.environment === environment);
                        return (
                            <div key={environment} className="flex flex-col gap-2">
                                <h3 className="flex items-center gap-2 text-small font-semibold">
                                    <Badge variant="info">{environment}</Badge>
                                    <Summary results={own} />
                                </h3>
                                {own.map((result) => (
                                    <TestResultCard
                                        key={result.id}
                                        workspaceId={workspaceId}
                                        result={result}
                                        showTest
                                        now={now}
                                        testLink={
                                            result.testId !== null ? (
                                                <Link
                                                    to="/tests/$testId"
                                                    params={{ testId: result.testId }}
                                                    className="font-mono text-mono-sm font-semibold text-foreground"
                                                >
                                                    {result.testKey}
                                                </Link>
                                            ) : undefined
                                        }
                                    />
                                ))}
                            </div>
                        );
                    })
                )}
            </section>
            <section aria-labelledby="ticket-test-changes" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-baseline gap-x-3">
                    <h2 id="ticket-test-changes" className="text-h3">
                        {t('tests.ticket.changes')}
                    </h2>
                    <span className="text-small text-muted-foreground">
                        {changes === 0
                            ? t('tests.ticket.noChanges')
                            : t('tests.ticket.changesNote')}
                    </span>
                </div>
                {tests.data.drafts.map((draft) => (
                    <ChangeBox
                        key={draft.id}
                        workspaceId={workspaceId}
                        kind="draft"
                        id={draft.id}
                        icon={<FilePlus2 aria-hidden="true" className="size-4 text-ok-text" />}
                        label={t('tests.ticket.newTest')}
                        testKey={draft.key}
                        title={draft.title}
                    >
                        <TextDiff
                            before=""
                            after={draft.markdown}
                            className="max-h-80 overflow-y-auto"
                        />
                    </ChangeBox>
                ))}
                {tests.data.revisions.map((revision) => (
                    <ChangeBox
                        key={revision.id}
                        workspaceId={workspaceId}
                        kind="revision"
                        id={revision.id}
                        icon={<FilePen aria-hidden="true" className="size-4 text-warn-text" />}
                        label={t('tests.ticket.changedTest', { version: revision.baseVersion })}
                        testKey={revision.testKey}
                        title={revision.testTitle}
                    >
                        <TextDiff before={revision.baseMarkdown} after={revision.markdown} />
                    </ChangeBox>
                ))}
            </section>
        </div>
    );
}

function Summary({ results }: { readonly results: readonly TestResult[] }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const counts = new Map<string, number>();
    for (const { status } of results) counts.set(status, (counts.get(status) ?? 0) + 1);
    return (
        <span className="flex flex-wrap items-center gap-2.5 text-small font-normal text-text-2">
            {[...counts.entries()].map(([status, count]) => (
                <span key={status} className="inline-flex items-center gap-1">
                    <span
                        aria-hidden="true"
                        className={`size-2 rounded-full ${RESULT_DOT[status as keyof typeof RESULT_DOT]}`}
                    />
                    {count} {t(`tests.status.${status}`).toLowerCase()}
                </span>
            ))}
        </span>
    );
}

function ChangeBox({
    workspaceId,
    kind,
    id,
    icon,
    label,
    testKey,
    title,
    children,
}: {
    readonly workspaceId: string;
    readonly kind: 'draft' | 'revision';
    readonly id: string;
    readonly icon: ReactNode;
    readonly label: string;
    readonly testKey: string;
    readonly title: string;
    readonly children: ReactNode;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const { decideDraft, decideRevision } = useTestMutations(workspaceId);
    const pending = decideDraft.isPending || decideRevision.isPending;
    const decide = async (accept: boolean) => {
        try {
            if (kind === 'draft') await decideDraft.mutateAsync({ id, accept });
            else await decideRevision.mutateAsync({ id, accept });
            announce(
                accept
                    ? t('tests.ticket.accepted', { key: testKey })
                    : t('tests.ticket.rejected', { key: testKey }),
                { snackbar: 'ok' },
            );
        } catch {
            announce(t('failed'), { snackbar: 'err' });
        }
    };
    return (
        <article className="flex flex-col gap-2.5 rounded-box border border-line bg-background px-4 py-3">
            <header className="flex flex-wrap items-center gap-2">
                {icon}
                <span className="text-small text-muted-foreground">{label}</span>
                <span className="font-mono text-mono-sm font-semibold">{testKey}</span>
                <span className="min-w-0 truncate text-body">{title}</span>
                <span className="ms-auto flex gap-1.5">
                    <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        aria-label={t('tests.ticket.acceptLabel', { key: testKey })}
                        onClick={() => void decide(true)}
                    >
                        <Check aria-hidden="true" className="size-3.5!" />
                        {t('tests.ticket.accept')}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={pending}
                        aria-label={t('tests.ticket.rejectLabel', { key: testKey })}
                        onClick={() => void decide(false)}
                    >
                        <X aria-hidden="true" className="size-3.5!" />
                        {t('tests.ticket.reject')}
                    </Button>
                </span>
            </header>
            {children}
        </article>
    );
}
