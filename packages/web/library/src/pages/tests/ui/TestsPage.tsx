import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { testBelongsTo, type TestCase, type TestResultStatus } from '@landed/contracts';
import {
    Badge,
    Button,
    Input,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import {
    COMMON_NAMESPACE,
    LoadFailed,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
} from '@landed/web-shell';
import { Copy, FileCode2, Folder, Hash, Laptop, Layers, Play, Plus, Search } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
    ResultStrip,
    TestIcon,
    TestResultBadge,
    groupTests,
    testQueries,
    useTestMutations,
    type TestGrouping,
} from '../../../entities/test';
import { NewTestDialog } from '../../../features/create-test';
import { RunTestsDialog } from '../../../features/run-tests';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { relativeTime } from '../../../shared/lib/relative-time';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

const ALL = 'all';
/** The result filter: every test, failing ones, passing ones, never run. */
type ResultFilter = typeof ALL | 'failing' | 'passing' | 'never';

/** A project the page shows only the tests of (a project's Tests page). */
export interface TestsPageProject {
    readonly id: string;
    readonly key: string;
    readonly name: string;
}

export interface TestsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
    /** On a project's Tests page: only the tests that belong to it (or to every project). */
    readonly project?: TestsPageProject;
}

/** The latest status of a test over its environments: failed wins, then the rest. */
function latestOf(test: TestCase): TestResultStatus | null {
    if (test.lastResults.length === 0) return null;
    if (test.lastResults.some(({ status }) => status === 'failed')) return 'failed';
    return test.lastResults.every(({ status }) => status === 'passed') ? 'passed' : 'blocked';
}

/**
 * `/tests` (and a project's Tests page): the `h1` "Tests", what Landed's tests are, "Run…" and
 * "New test"; a search, Group by (Area · Tag · Project) and a result filter; then the tests by
 * where they live — **Landed** and **Machines** (per worker, `~/.landed/tests`, read only, "Copy
 * into Landed") — and in each by area, tag or project. Each row: a box to pick it for a run, its
 * id (the link to its page), title, tags, the last result per environment, whether a script is
 * cached, and its last runs. Titled "Tests – Landed".
 */
export function TestsPage({ workspaceId, project }: TestsPageProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(
        project ? t('tests.projectTitle', { project: project.name }) : t('tests.title'),
    );
    const api = useApiClient();
    const navigate = useNavigate();
    const announce = useAnnounce();
    const canEdit = useCanEditLibrary();
    const searchId = useId();
    const filterLabelId = useId();
    const reasonId = useId();
    const [query, setQuery] = useState('');
    const [grouping, setGrouping] = useState<TestGrouping>('area');
    const [filter, setFilter] = useState<ResultFilter>(ALL);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [creating, setCreating] = useState(false);
    const [running, setRunning] = useState<readonly TestCase[] | null>(null);
    const [now] = useState(() => Date.now());
    const tests = useQuery(testQueries.list(api, workspaceId));
    const { copy } = useTestMutations(workspaceId);
    const all = tests.data?.tests;
    const needle = query.trim().toLowerCase();
    const shown = (all ?? []).filter((test) => {
        if (project && !testBelongsTo(test, project)) return false;
        const latest = latestOf(test);
        if (filter === 'failing' && latest !== 'failed') return false;
        if (filter === 'passing' && latest !== 'passed') return false;
        if (filter === 'never' && latest !== null) return false;
        return (
            needle === '' ||
            `${test.key} ${test.title} ${test.area} ${test.tags.join(' ')} ${test.linked.join(' ')}`
                .toLowerCase()
                .includes(needle)
        );
    });
    const landed = shown.filter(({ source }) => source === 'landed');
    const machines = tests.data?.machines ?? [];
    const failing = (all ?? []).filter((test) => latestOf(test) === 'failed').length;
    const pickedTests = shown.filter(({ id }) => picked.has(id));

    const toggle = (id: string) =>
        setPicked((now) => {
            const next = new Set(now);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const copyIntoLanded = async (test: TestCase) => {
        try {
            const made = await copy.mutateAsync(test.id);
            announce(t('tests.copied', { key: made.key }), { snackbar: 'ok' });
        } catch {
            announce(t('tests.copyFailed', { key: test.key }), { snackbar: 'err' });
        }
    };

    const rowsOf = (list: readonly TestCase[]) =>
        groupTests(list, grouping, t('tests.ungrouped')).map((group) => (
            <GroupBox
                key={group.key}
                title={group.key}
                icon={grouping === 'area' ? Folder : grouping === 'tag' ? Hash : Layers}
                count={group.tests.length}
            >
                {group.tests.map((test) => (
                    <TestRow
                        key={`${group.key}:${test.id}`}
                        test={test}
                        picked={picked.has(test.id)}
                        onPick={() => toggle(test.id)}
                        now={now}
                        locale={i18n.language}
                        action={
                            test.source === 'machine' && canEdit ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={t('tests.copyInto.label', { key: test.key })}
                                    onClick={() => void copyIntoLanded(test)}
                                >
                                    <Copy aria-hidden="true" className="size-3.5!" />
                                    {t('tests.copyInto.action')}
                                </Button>
                            ) : null
                        }
                    />
                ))}
            </GroupBox>
        ));

    let content: ReactNode;
    if (all) {
        content =
            all.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                    <TestIcon size="lg" />
                    <p className="text-h2">{t('tests.empty.heading')}</p>
                    <p className="max-w-110 text-muted-foreground">{t('tests.empty.text')}</p>
                    {canEdit && (
                        <Button type="button" size="lg" onClick={() => setCreating(true)}>
                            {t('tests.new')}
                        </Button>
                    )}
                </div>
            ) : (
                <>
                    <Section
                        icon={Layers}
                        title={t('tests.section.landed')}
                        count={landed.length}
                        note={t('tests.section.landedNote')}
                    >
                        {landed.length === 0 ? (
                            <p className="rounded-panel border border-dashed border-line-3 px-6 py-6 text-center text-small text-muted-foreground">
                                {t('tests.noneHere')}
                            </p>
                        ) : (
                            rowsOf(landed)
                        )}
                    </Section>
                    <Section
                        icon={Laptop}
                        title={t('tests.section.machines')}
                        count={shown.length - landed.length}
                        note={t('tests.section.machinesNote')}
                    >
                        {machines.length === 0 ? (
                            <p className="rounded-panel border border-dashed border-line-3 px-6 py-6 text-center text-small text-muted-foreground">
                                {t('tests.noMachines')}
                            </p>
                        ) : (
                            machines.map((machine) => {
                                const own = shown.filter(
                                    ({ workerId }) => workerId === machine.workerId,
                                );
                                return (
                                    <div key={machine.workerId} className="flex flex-col gap-2">
                                        <h3 className="flex flex-wrap items-center gap-2 text-small">
                                            <Laptop
                                                aria-hidden="true"
                                                className="size-3.5 text-mod-text"
                                            />
                                            <span className="font-mono text-mono-sm font-semibold">
                                                {machine.workerName}
                                            </span>
                                            <span className="text-muted-foreground">
                                                · ~/.landed/tests ·{' '}
                                                {machine.online
                                                    ? t('tests.online')
                                                    : t('tests.offline')}
                                                {machine.scannedAt &&
                                                    ` · ${t('tests.readAgo', { when: relativeTime(machine.scannedAt, now, i18n.language) })}`}
                                            </span>
                                            <Badge>{own.length}</Badge>
                                        </h3>
                                        {own.length === 0 ? (
                                            <p className="text-small text-muted-foreground">
                                                {t('tests.noneHere')}
                                            </p>
                                        ) : (
                                            rowsOf(own)
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </Section>
                </>
            );
    } else if (tests.isError) {
        content = <LoadFailed onRetry={() => void tests.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-12 rounded-box" />
                <span aria-hidden="true" className="m-skel h-12 rounded-box" />
                <span aria-hidden="true" className="m-skel h-12 rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    {project ? (
                        <h2 className="text-h2">{t('tests.heading')}</h2>
                    ) : (
                        <h1 className="text-h1 tracking-[-0.015em]">{t('tests.heading')}</h1>
                    )}
                    <p className="text-muted-foreground">
                        {project ? t('tests.projectIntro') : t('tests.intro')}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('readOnly')}
                        </p>
                    )}
                    <Button
                        type="button"
                        variant="secondary"
                        disabled={shown.length === 0}
                        onClick={() => setRunning(pickedTests.length > 0 ? pickedTests : shown)}
                    >
                        <Play aria-hidden="true" className="size-3.5!" />
                        {pickedTests.length > 0
                            ? t('tests.runPicked', { count: pickedTests.length })
                            : t('tests.runShown', { count: shown.length })}
                    </Button>
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(true)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('tests.new')}
                    </Button>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-56 flex-1 sm:max-w-80">
                    <label htmlFor={searchId} className="sr-only">
                        {t('tests.search')}
                    </label>
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        id={searchId}
                        type="search"
                        value={query}
                        placeholder={t('tests.search')}
                        autoComplete="off"
                        className="ps-8"
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>
                <SegmentedControl
                    legend={t('tests.groupBy')}
                    legendHidden
                    value={grouping}
                    onValueChange={(value) => setGrouping(value as TestGrouping)}
                    options={[
                        { value: 'area', label: t('tests.group.area') },
                        { value: 'tag', label: t('tests.group.tag') },
                        { value: 'project', label: t('tests.group.project') },
                    ]}
                />
                <Select value={filter} onValueChange={(value) => setFilter(value as ResultFilter)}>
                    <SelectTrigger aria-labelledby={filterLabelId} className="w-auto gap-1.5">
                        <span id={filterLabelId} className="text-muted-foreground">
                            {t('tests.resultFilter')}
                        </span>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t('tests.filter.all')}</SelectItem>
                        <SelectItem value="failing">{t('tests.filter.failing')}</SelectItem>
                        <SelectItem value="passing">{t('tests.filter.passing')}</SelectItem>
                        <SelectItem value="never">{t('tests.filter.never')}</SelectItem>
                    </SelectContent>
                </Select>
                {all && (
                    <p role="status" className="ms-auto text-small text-muted-foreground">
                        {t('tests.count', { count: shown.length })}
                        {failing > 0 && ` · ${t('tests.failingCount', { count: failing })}`}
                    </p>
                )}
            </div>
            {content}
            <NewTestDialog
                workspaceId={workspaceId}
                open={creating && canEdit}
                onOpenChange={setCreating}
                onCreated={(test) =>
                    void navigate({ to: '/tests/$testId', params: { testId: test.id } })
                }
            />
            <RunTestsDialog
                workspaceId={workspaceId}
                open={running !== null}
                onOpenChange={(open) => {
                    if (!open) setRunning(null);
                }}
                tests={running ?? []}
            />
        </div>
    );
}

function Section({
    icon: Icon,
    title,
    count,
    note,
    children,
}: {
    readonly icon: typeof Layers;
    readonly title: string;
    readonly count: number;
    readonly note: string;
    readonly children: ReactNode;
}) {
    const headingId = useId();
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 id={headingId} className="flex items-center gap-2 text-body font-semibold">
                    <Icon
                        aria-hidden="true"
                        className="size-4 text-muted-foreground"
                        strokeWidth={1.9}
                    />
                    {title}
                    <span className="font-normal text-muted-foreground">{count}</span>
                </h2>
                <span className="text-small text-muted-foreground">· {note}</span>
            </div>
            {children}
        </section>
    );
}

function GroupBox({
    title,
    icon: Icon,
    count,
    children,
}: {
    readonly title: string;
    readonly icon: typeof Folder;
    readonly count: number;
    readonly children: ReactNode;
}) {
    return (
        <div className="overflow-hidden rounded-panel border border-line bg-background">
            <h3 className="flex min-h-10 items-center gap-2 border-b border-line bg-muted-bg/40 px-3 py-1.5">
                <Icon
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground"
                    strokeWidth={1.9}
                />
                <span className="font-mono text-mono-sm font-semibold">{title}</span>
                <span className="rounded-full bg-muted-bg px-1.5 text-caption font-normal text-text-2">
                    {count}
                </span>
            </h3>
            <ul className="divide-y divide-line">{children}</ul>
        </div>
    );
}

function TestRow({
    test,
    picked,
    onPick,
    action,
}: {
    readonly test: TestCase;
    readonly picked: boolean;
    readonly onPick: () => void;
    readonly now: number;
    readonly locale: string;
    readonly action: ReactNode;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const boxId = useId();
    return (
        <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 px-3 py-2.5 transition-colors hover:bg-muted-bg/50 md:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
            <input
                id={boxId}
                type="checkbox"
                checked={picked}
                onChange={onPick}
                aria-label={t('tests.pick', { key: test.key })}
                className="size-4 accent-[var(--link)]"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <Link
                        to="/tests/$testId"
                        params={{ testId: test.id }}
                        className="font-mono text-mono-sm font-semibold text-foreground no-underline hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                    >
                        {test.key}
                    </Link>
                    <span className="min-w-0 text-body [overflow-wrap:anywhere]">{test.title}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                    {test.tags.map((tag) => (
                        <span
                            key={tag}
                            className="rounded-[5px] bg-muted-bg px-1.5 text-caption text-text-2"
                        >
                            {tag}
                        </span>
                    ))}
                    {test.linked.map((key) => (
                        <span
                            key={key}
                            className="rounded-[5px] bg-info-bg px-1.5 font-mono text-caption text-info-text"
                        >
                            {key}
                        </span>
                    ))}
                </div>
            </div>
            <div className="col-start-2 flex flex-wrap items-center gap-1.5 md:col-start-auto md:justify-end">
                {test.lastResults.length === 0 ? (
                    <span className="text-small text-muted-foreground">{t('tests.neverRun')}</span>
                ) : (
                    test.lastResults.map((result) => (
                        <TestResultBadge
                            key={result.environment}
                            status={result.status}
                            prefix={result.environment}
                        />
                    ))
                )}
                <span
                    title={test.script !== null ? t('tests.scriptCached') : t('tests.noScript')}
                    className={`inline-flex items-center gap-1 text-caption ${test.script !== null ? 'text-ok-text' : 'text-muted-foreground'}`}
                >
                    <FileCode2 aria-hidden="true" className="size-3.5" />
                    {test.script !== null ? t('tests.script') : t('tests.noScriptShort')}
                </span>
            </div>
            <div className="col-start-2 flex items-center gap-2 md:col-start-auto md:justify-end">
                <ResultStrip results={test.recent} />
                {action}
            </div>
        </li>
    );
}
