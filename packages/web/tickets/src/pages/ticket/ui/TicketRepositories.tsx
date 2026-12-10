import { type RepoChange, type TicketDetail } from '@landed/contracts';
import { CopyButton } from '@landed/design-system';
import { ExternalLink } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';

/**
 * "Repositories" beside the ticket: each repository it works in (the primary first) with
 * the ticket's branch in it, what that branch changed against the main branch ("4 files, +120
 * −8, 2 commits", or "No changes") as the worker last reported it, and the worktree's path on
 * the worker with a copy button, and its pull request once a Push & PR block opened one (or
 * where it pushed the branch). A repository no job has worked in yet says so.
 */
export function TicketRepositories({ ticket }: { readonly ticket: TicketDetail }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const headingId = useId();
    const changes = new Map(ticket.repoChanges.map((change) => [change.key, change]));
    const pushed = new Map(ticket.pullRequests.map((one) => [one.repo, one]));
    // Its chosen repositories in their order (the first is primary), then any other it worked in.
    const rank = (key: string) => {
        const index = ticket.repos.indexOf(key);
        return index === -1 ? ticket.repos.length : index;
    };
    const repositories = [...ticket.repositories].sort((a, b) => rank(a.key) - rank(b.key));
    const primary = ticket.repos[0] ?? null;
    if (repositories.length === 0) return null;
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-3 rounded-card border border-line px-4.5 py-4"
        >
            <h2 id={headingId} className="text-h3">
                {t('repositories.heading')}
            </h2>
            <ul className="flex flex-col divide-y divide-line">
                {repositories.map((repository) => {
                    const change = changes.get(repository.key);
                    const pr = pushed.get(repository.key);
                    return (
                        <li
                            key={repository.key}
                            className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0"
                        >
                            <div className="flex flex-wrap items-baseline gap-x-2">
                                <span className="font-mono font-semibold">{repository.key}</span>
                                {repository.key === primary && (
                                    <span className="text-small text-muted-foreground">
                                        {t('repositories.primary')}
                                    </span>
                                )}
                            </div>
                            <span className="font-mono text-mono-sm text-text-2 [overflow-wrap:anywhere]">
                                {change?.branch ?? ticket.branch}
                                <span className="text-muted-foreground">
                                    {' '}
                                    {t('repositories.from', { branch: repository.mainBranch })}
                                </span>
                            </span>
                            <span className={change ? 'text-text-2' : 'text-muted-foreground'}>
                                {change ? (
                                    <ChangeSummary change={change} />
                                ) : (
                                    t('repositories.notYet')
                                )}
                            </span>
                            {pr && (
                                <span className="flex flex-wrap items-center gap-x-2 text-text-2">
                                    {pr.url !== null && pr.url.startsWith('https://') ? (
                                        <a
                                            href={pr.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="inline-flex items-center gap-1 font-medium text-link underline-offset-2 hover:underline"
                                        >
                                            {pr.number === null
                                                ? t('repositories.pullRequest')
                                                : t('repositories.pullRequestNumbered', {
                                                      number: pr.number,
                                                  })}
                                            <ExternalLink aria-hidden="true" className="size-3" />
                                            <span className="sr-only">
                                                {t('repositories.opensInNewTab')}
                                            </span>
                                        </a>
                                    ) : null}
                                    <span className="text-small text-muted-foreground">
                                        {t('repositories.pushed', {
                                            remote: pr.remote,
                                            sha: pr.headSha.slice(0, 7),
                                        })}
                                    </span>
                                </span>
                            )}
                            {change && (
                                <div className="flex min-w-0 items-start gap-1">
                                    <code className="min-w-0 flex-1 pt-1 font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                                        {change.path}
                                    </code>
                                    <CopyButton
                                        text={change.path}
                                        label={t('repositories.copy')}
                                        copiedLabel={t('repositories.copied')}
                                        failedLabel={t('repositories.copyFailed')}
                                        aria-label={t('repositories.copyPath', {
                                            key: repository.key,
                                        })}
                                    />
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/** "4 files, +120 −8, 2 commits", or "No changes". */
function ChangeSummary({ change }: { readonly change: RepoChange }) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    if (change.files === 0 && change.commits === 0) return <>{t('repositories.noChanges')}</>;
    const parts = [
        t('repositories.files', { count: change.files }),
        t('repositories.lines', { insertions: change.insertions, deletions: change.deletions }),
        ...(change.commits > 0 ? [t('repositories.commits', { count: change.commits })] : []),
    ];
    return <>{parts.join(', ')}</>;
}
