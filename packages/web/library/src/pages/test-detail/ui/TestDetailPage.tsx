import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    TestingErrorCode,
    parseTestMarkdown,
    type TestCase,
    type TestDetail,
    type TestVersion,
} from '@landed/contracts';
import { Alert, AlertDescription, Badge, Button, CodeBlock } from '@landed/design-system';
import {
    ApiError,
    COMMON_NAMESPACE,
    LoadFailed,
    TranslatedMarkdown,
    TranslatedMarkdownEditor,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
} from '@landed/web-shell';
import { ArrowLeft, Copy, Laptop, Layers, Pencil, Play, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TestIcon, TestResultCard, testQueries, useTestMutations } from '../../../entities/test';
import { RunTestsDialog } from '../../../features/run-tests';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { relativeTime } from '../../../shared/lib/relative-time';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { RailCard } from '../../../shared/ui/RailCard';
import { TextDiff } from '../../../shared/ui/TextDiff';

export interface TestDetailPageProps {
    readonly workspaceId: string;
    readonly testId: string;
}

/**
 * `/tests/$testId`: one test — its id, title and where it lives; its steps and expected results
 * rendered (an Owner or an Admin edits a Landed test's Markdown in place); its recent results
 * with their evidence; its cached Playwright script; its history (versions, each with a diff to
 * the one before, and pending revisions from tickets); and its front matter as details beside.
 * A machine test is read only, with "Copy into Landed".
 */
export function TestDetailPage({ workspaceId, testId }: TestDetailPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const detail = useQuery(testQueries.detail(api, workspaceId, testId));
    useDocumentTitle(
        detail.data ? `${detail.data.test.key} · ${t('tests.title')}` : t('tests.title'),
    );
    if (detail.data) return <TestView workspaceId={workspaceId} detail={detail.data} />;
    if (detail.isError) return <LoadFailed onRetry={() => void detail.refetch()} />;
    return (
        <div aria-busy="true" className="flex flex-col gap-3">
            <p className="sr-only">{tCommon('pending')}</p>
            <span aria-hidden="true" className="m-skel h-12 w-1/2 rounded-box" />
            <span aria-hidden="true" className="m-skel h-64 rounded-box" />
        </div>
    );
}

function TestView({
    workspaceId,
    detail,
}: {
    readonly workspaceId: string;
    readonly detail: TestDetail;
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const navigate = useNavigate();
    const announce = useAnnounce();
    const canEdit = useCanEditLibrary();
    const { update, remove, copy } = useTestMutations(workspaceId);
    const test = detail.test;
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(test.markdown);
    const [error, setError] = useState<string | null>(null);
    const [running, setRunning] = useState(false);
    const [now] = useState(() => Date.now());
    const landed = test.source === 'landed';
    const problems = editing ? parseTestMarkdown(text).problems : [];

    async function save(): Promise<void> {
        setError(null);
        try {
            await update.mutateAsync({
                id: test.id,
                input: { markdown: text, version: test.version },
            });
            announce(t('tests.saved', { key: test.key }), { snackbar: 'ok' });
            setEditing(false);
        } catch (caught) {
            setError(
                caught instanceof ApiError && caught.code === TestingErrorCode.enum.TestChanged
                    ? t('tests.changedMeanwhile')
                    : caught instanceof ApiError &&
                        caught.code === TestingErrorCode.enum.TestKeyTaken
                      ? t('tests.keyTaken')
                      : t('failed'),
            );
        }
    }

    return (
        <div className="flex flex-col gap-6">
            <Link
                to="/tests"
                className="inline-flex w-fit items-center gap-1.5 text-small text-muted-foreground no-underline hover:text-foreground"
            >
                <ArrowLeft aria-hidden="true" className="size-3.5" />
                {t('tests.back')}
            </Link>
            <header className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-3">
                    <TestIcon size="lg" />
                    <div className="flex min-w-0 flex-col gap-1">
                        <p className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-mono-sm font-semibold">{test.key}</span>
                            <Badge
                                variant={landed ? 'info' : 'mod'}
                                icon={landed ? <Layers /> : <Laptop />}
                            >
                                {landed
                                    ? t('tests.source.landed')
                                    : t('tests.source.machine', { worker: test.workerName ?? '?' })}
                            </Badge>
                            {test.status === 'draft' && (
                                <Badge variant="warn">
                                    {t('tests.draftOf', { ticket: test.ticketKey ?? '' })}
                                </Badge>
                            )}
                        </p>
                        <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                            {test.title}
                        </h1>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={() => setRunning(true)}>
                        <Play aria-hidden="true" className="size-3.5!" />
                        {t('tests.runOne')}
                    </Button>
                    {landed && canEdit && !editing && (
                        <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
                            <Pencil aria-hidden="true" className="size-3.5!" />
                            {t('tests.edit')}
                        </Button>
                    )}
                    {!landed && canEdit && (
                        <Button
                            type="button"
                            variant="secondary"
                            loading={copy.isPending}
                            onClick={() =>
                                void copy.mutateAsync(test.id).then((made) => {
                                    announce(t('tests.copied', { key: made.key }), {
                                        snackbar: 'ok',
                                    });
                                    void navigate({
                                        to: '/tests/$testId',
                                        params: { testId: made.id },
                                    });
                                })
                            }
                        >
                            <Copy aria-hidden="true" className="size-3.5!" />
                            {t('tests.copyInto.action')}
                        </Button>
                    )}
                    {landed && canEdit && (
                        <Button
                            type="button"
                            variant="ghost"
                            aria-label={t('tests.delete', { key: test.key })}
                            onClick={() => {
                                if (!window.confirm(t('tests.deleteConfirm', { key: test.key })))
                                    return;
                                void remove
                                    .mutateAsync(test.id)
                                    .then(() => navigate({ to: '/tests' }));
                            }}
                        >
                            <Trash2 aria-hidden="true" className="size-3.5!" />
                        </Button>
                    )}
                </div>
            </header>
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
                <div className="flex min-w-0 flex-col gap-6">
                    <Block title={t('tests.steps')}>
                        {editing ? (
                            <div className="flex flex-col gap-3">
                                <TranslatedMarkdownEditor
                                    editor="code"
                                    kind="test"
                                    defaultMode="write"
                                    fieldLabel={t('tests.markdown')}
                                    rows={22}
                                    frontmatter
                                    value={text}
                                    onValueChange={setText}
                                />
                                {problems.map((problem) => (
                                    <p key={problem} className="text-small text-warn-text">
                                        {problem}
                                    </p>
                                ))}
                                {error && (
                                    <Alert variant="err">
                                        <AlertDescription>{error}</AlertDescription>
                                    </Alert>
                                )}
                                <div className="flex gap-2">
                                    <Button
                                        type="button"
                                        disabled={problems.length > 0}
                                        loading={update.isPending}
                                        onClick={() => void save()}
                                    >
                                        {t('tests.save')}
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        onClick={() => {
                                            setText(test.markdown);
                                            setEditing(false);
                                        }}
                                    >
                                        {t('cancel')}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="rounded-box border border-line bg-background px-5 py-4">
                                <TranslatedMarkdown>{test.body}</TranslatedMarkdown>
                            </div>
                        )}
                    </Block>
                    <Block title={t('tests.results', { count: detail.results.length })}>
                        {detail.results.length === 0 ? (
                            <p className="text-small text-muted-foreground">{t('tests.noRuns')}</p>
                        ) : (
                            <div className="flex flex-col gap-2.5">
                                {detail.results.slice(0, 10).map((result) => (
                                    <TestResultCard
                                        key={result.id}
                                        workspaceId={workspaceId}
                                        result={result}
                                        now={now}
                                    />
                                ))}
                            </div>
                        )}
                    </Block>
                    <Block title={t('tests.scriptHeading')}>
                        {test.script === null ? (
                            <p className="text-small text-muted-foreground">
                                {t('tests.noScriptText')}
                            </p>
                        ) : (
                            <div className="flex flex-col gap-1.5">
                                <p className="text-small text-muted-foreground">
                                    {t('tests.scriptText', {
                                        when: test.scriptUpdatedAt
                                            ? relativeTime(test.scriptUpdatedAt, now, i18n.language)
                                            : '',
                                    })}
                                </p>
                                <CodeBlock
                                    code={test.script}
                                    language="typescript"
                                    label={`${test.key}.spec.ts`}
                                    lineNumbers
                                    collapsedLines={18}
                                />
                            </div>
                        )}
                    </Block>
                    {landed && <History test={test} versions={detail.versions} now={now} />}
                </div>
                <aside className="flex flex-col gap-4" aria-label={t('tests.details')}>
                    <RailCard title={t('tests.details')}>
                        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-small">
                            <Fact label={t('tests.field.area')} value={test.area || '—'} mono />
                            <Fact
                                label={t('tests.field.tags')}
                                value={test.tags.join(', ') || '—'}
                            />
                            <Fact
                                label={t('tests.field.linked')}
                                value={test.linked.join(', ') || '—'}
                                mono
                            />
                            <Fact
                                label={t('tests.field.projects')}
                                value={test.projects.join(', ') || t('tests.allProjects')}
                            />
                            <Fact
                                label={t('tests.field.needs')}
                                value={test.needs.join(', ') || '—'}
                            />
                            <Fact
                                label={t('tests.field.setup')}
                                value={test.setup.join(', ') || '—'}
                                mono
                            />
                            <Fact
                                label={t('tests.field.code')}
                                value={test.code.join(', ') || '—'}
                                mono
                            />
                            {test.path !== null && (
                                <Fact
                                    label={t('tests.field.path')}
                                    value={`~/.landed/tests/${test.path}`}
                                    mono
                                />
                            )}
                            {landed && (
                                <Fact label={t('tests.field.version')} value={`v${test.version}`} />
                            )}
                        </dl>
                    </RailCard>
                    {test.lastResults.length > 0 && (
                        <RailCard title={t('tests.lastPerEnv')}>
                            <ul className="flex flex-col gap-1.5 text-small">
                                {test.lastResults.map((result) => (
                                    <li
                                        key={result.environment}
                                        className="flex items-center justify-between gap-2"
                                    >
                                        <span className="font-mono text-mono-sm">
                                            {result.environment}
                                        </span>
                                        <Badge
                                            variant={
                                                result.status === 'passed'
                                                    ? 'ok'
                                                    : result.status === 'failed'
                                                      ? 'err'
                                                      : 'neutral'
                                            }
                                            dot
                                        >
                                            {t(`tests.status.${result.status}`)}
                                        </Badge>
                                    </li>
                                ))}
                            </ul>
                        </RailCard>
                    )}
                </aside>
            </div>
            <RunTestsDialog
                workspaceId={workspaceId}
                open={running}
                onOpenChange={setRunning}
                tests={[test]}
            />
        </div>
    );
}

function Block({ title, children }: { readonly title: string; readonly children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2.5">
            <h2 className="text-h3">{title}</h2>
            {children}
        </section>
    );
}

function Fact({
    label,
    value,
    mono = false,
}: {
    readonly label: string;
    readonly value: string;
    readonly mono?: boolean;
}) {
    return (
        <>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={`${mono ? 'font-mono text-mono-sm' : ''} [overflow-wrap:anywhere]`}>
                {value}
            </dd>
        </>
    );
}

/** The versions, newest first, each with what it changed; and revisions waiting in tickets. */
function History({
    test,
    versions,
    now,
}: {
    readonly test: TestCase;
    readonly versions: readonly TestVersion[];
    readonly now: number;
}) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const [open, setOpen] = useState<number | null>(
        versions.length > 1 ? (versions[0]?.version ?? null) : null,
    );
    return (
        <section className="flex flex-col gap-2.5">
            <h2 className="text-h3">{t('tests.history')}</h2>
            {test.revisions.map((revision) => (
                <div
                    key={revision.id}
                    className="flex flex-col gap-2 rounded-box border border-warn/40 bg-warn-bg/30 px-4 py-3"
                >
                    <p className="text-small">
                        {t('tests.pendingRevision', {
                            ticket: revision.ticketKey,
                            author: revision.authorName ?? t('tests.anAgent'),
                        })}
                    </p>
                    <TextDiff before={revision.baseMarkdown} after={revision.markdown} />
                </div>
            ))}
            <ol className="flex flex-col divide-y divide-line rounded-box border border-line bg-background">
                {versions.map((version, index) => {
                    const previous = versions[index + 1];
                    const expanded = open === version.version;
                    return (
                        <li key={version.version} className="flex flex-col gap-2 px-4 py-2.5">
                            <button
                                type="button"
                                aria-expanded={expanded}
                                onClick={() => setOpen(expanded ? null : version.version)}
                                className="flex flex-wrap items-center gap-2 text-start text-small focus-visible:shadow-focus focus-visible:outline-none"
                            >
                                <span className="font-semibold">v{version.version}</span>
                                <span className="text-text-2">{version.note}</span>
                                <span className="text-muted-foreground">
                                    {[
                                        version.byName,
                                        relativeTime(version.createdAt, now, i18n.language),
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </span>
                            </button>
                            {expanded && (
                                <TextDiff
                                    before={previous?.markdown ?? ''}
                                    after={version.markdown}
                                />
                            )}
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}
