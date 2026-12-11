import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { isTestRunOver, type Agent, type SkillIndexRefresh } from '@landed/contracts';
import {
    Badge,
    Button,
    Input,
    SegmentedControl,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { useShownWorkspace } from '@landed/web-onboarding';
import {
    COMMON_NAMESPACE,
    LoadFailed,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
} from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { Copy, Files, Info, Plus, RefreshCw, Search, Upload } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    duplicateGroups,
    duplicateKey,
    isScript,
    LIBRARY_INDEX_ROOT,
    skillIndexQueries,
    SkillIcon,
    SkillLocationBadge,
    useRefreshSkillIndex,
    useSkillCatalog,
    type CatalogSkill,
} from '../../../entities/skill';
import { testRunQueries } from '../../../entities/test-run';
import { CopyFailed, useCopyToLanded, type CopySource } from '../../../features/copy-to-landed';
import { NewSkillDialog, SkillStart } from '../../../features/create-skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import { Code } from '../../../shared/ui/Code';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';

/** Which skills the list shows, by where they live. */
const Filter = {
    All: 'all',
    Landed: 'landed',
    Repo: 'repo',
    Global: 'global',
    Duplicates: 'duplicates',
} as const;
type Filter = (typeof Filter)[keyof typeof Filter];

const isFilter = (value: string): value is Filter =>
    (Object.values(Filter) as string[]).includes(value);

export interface SkillsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/** The agents that list a skill; none for a Global skill, which cannot be assigned. */
function usersOf(skill: CatalogSkill, agents: readonly Agent[]): Agent[] {
    if (skill.location === 'global') return [];
    const ref = skill.ref;
    return agents.filter((agent) =>
        agent.skills.some((one) =>
            one.kind === 'landed' && ref.kind === 'landed'
                ? one.skillId === ref.skillId
                : one.kind === 'repo' &&
                  ref.kind === 'repo' &&
                  one.repositoryId === ref.repositoryId &&
                  one.folder === ref.folder,
        ),
    );
}

/**
 * `/skills`: the `h1` "Skills", what a skill is and where it lives, Refresh, "Import folder"
 * and "New skill" (for an Owner or an Admin); filters All / Landed / Repositories / Global and
 * a search; then one table of every skill — Landed skills, each repository's
 * `.claude/skills/<folder>` (Repo) and opted-in machines' `~/.claude/skills/<folder>` (Global)
 * — with its location, files and the agents that use it. Repo and Global skills open
 * read-only; an Owner or an Admin can select some and copy them to Landed. A folder name used
 * in two or more places shows "Duplicates" (and a filter) with "Merge…". Titled
 * "Skills – Landed".
 */
export function SkillsPage({ workspaceId }: SkillsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('skills.title'));
    const api = useApiClient();
    const queryClient = useQueryClient();
    const announce = useAnnounce();
    const navigate = useNavigate();
    const workspace = useShownWorkspace();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const searchId = useId();
    const [filter, setFilter] = useState<Filter>(Filter.All);
    const [query, setQuery] = useState('');
    const [creating, setCreating] = useState<SkillStart | null>(null);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const catalog = useSkillCatalog(workspaceId);
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const refresh = useRefreshSkillIndex(workspaceId);
    const [refreshed, setRefreshed] = useState<SkillIndexRefresh | null>(null);
    const copy = useCopyToLanded(workspaceId);
    const [copied, setCopied] = useState(0);

    // A refresh's scans: the index is read again once every one is over.
    const scans = useQueries({
        queries: (refreshed?.testRunIds ?? []).map((id) =>
            testRunQueries.detail(api, workspaceId, id),
        ),
    });
    const scanning =
        refresh.isPending ||
        (refreshed !== null &&
            scans.some((scan) => scan.data === undefined || !isTestRunOver(scan.data.state)));
    const scansOver = refreshed !== null && !scanning;
    useEffect(() => {
        if (!scansOver) return;
        void queryClient.invalidateQueries({
            queryKey: skillIndexQueries.index(api, workspaceId).queryKey,
        });
        void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
    }, [scansOver, queryClient, api, workspaceId]);

    const all = catalog.all;
    const duplicates = duplicateGroups(all ?? []);
    const isDuplicate = (skill: CatalogSkill) => duplicates.has(duplicateKey(skill));
    const needle = query.trim().toLowerCase();
    const list = all
        ?.filter(
            (skill) =>
                (filter === Filter.All ||
                    (filter === Filter.Duplicates
                        ? isDuplicate(skill)
                        : skill.location === filter)) &&
                (needle === '' ||
                    `${skill.name} ${skill.description} ${skill.folder}`
                        .toLowerCase()
                        .includes(needle)),
        )
        // The Duplicates filter lists each folder name's copies together.
        .sort((a, b) =>
            filter === Filter.Duplicates ? duplicateKey(a).localeCompare(duplicateKey(b)) : 0,
        );
    const takenFolders = new Set(catalog.landed.map(({ folder }) => folder));
    const copyable = (all ?? []).filter(
        (skill) => skill.location !== 'landed' && picked.has(skill.key),
    );
    const workerNames = new Map((workers.data?.workers ?? []).map((one) => [one.id, one.name]));
    const repoNames = new Map(
        (repositories.data?.repositories ?? []).map((one) => [one.id, one.name || one.key]),
    );

    /** Where a Repo or Global skill can be read now: an online worker that has it. */
    function sourceOf(skill: CatalogSkill): CopySource | null {
        const online = (workers.data?.workers ?? []).filter(isOnline);
        if (skill.location === 'repo') {
            const repository = repositories.data?.repositories.find(
                ({ id }) => id === skill.repositoryId,
            );
            const worker = online.find((one) =>
                repository?.locations.some(({ workerId }) => workerId === one.id),
            );
            return worker === undefined
                ? null
                : {
                      target: {
                          location: 'repo',
                          repositoryId: skill.repositoryId,
                          folder: skill.folder,
                      },
                      workerId: worker.id,
                  };
        }
        if (skill.location === 'global') {
            return online.some(({ id }) => id === skill.workerId)
                ? {
                      target: {
                          location: 'global',
                          workerId: skill.workerId,
                          folder: skill.folder,
                      },
                      workerId: skill.workerId,
                  }
                : null;
        }
        return null;
    }

    async function copyPicked(): Promise<void> {
        const sources = copyable.map(sourceOf);
        if (sources.some((source) => source === null)) {
            announce(t('copyToLanded.offline'), { snackbar: 'err' });
            return;
        }
        setCopied(0);
        try {
            const made = await copy.mutateAsync({
                sources: sources.flatMap((source) => (source === null ? [] : [source])),
                takenFolders,
                onCopied: setCopied,
            });
            setPicked(new Set());
            announce(t('copyToLanded.copied', { count: made.length }), { snackbar: 'ok' });
        } catch (error) {
            announce(
                error instanceof CopyFailed && error.reason === 'invalid'
                    ? t('copyToLanded.invalid')
                    : t('copyToLanded.failed'),
                { snackbar: 'err' },
            );
        }
    }

    const refreshStatus = (() => {
        if (refresh.isError) return t('skills.refreshFailed');
        if (scanning) return t('skills.refreshing');
        if (refreshed === null) return null;
        const unreachable = [
            ...refreshed.unreachableRepositoryIds.map((id) => repoNames.get(id) ?? id),
            ...refreshed.unreachableWorkerIds.map((id) => workerNames.get(id) ?? id),
        ];
        return unreachable.length > 0
            ? t('skills.refreshedExcept', { places: unreachable.join(', ') })
            : t('skills.refreshed');
    })();

    let content;
    if (list && list.length === 0 && all && all.length > 0) {
        content = (
            <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                {t('skills.noneHere')}
            </p>
        );
    } else if (list && list.length === 0) {
        content = (
            <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                <SkillIcon size="lg" />
                <p className="text-h2">{t('skills.empty.heading')}</p>
                <p className="max-w-110 text-muted-foreground">{t('skills.empty.text')}</p>
            </div>
        );
    } else if (list) {
        content = (
            <Table>
                <TableCaption hidden>
                    {t('skills.tableCaption', { workspace: workspace.name })}
                </TableCaption>
                <TableHeader>
                    <TableRow>
                        {canEdit && (
                            <TableHead className="w-10">
                                <span className="sr-only">{t('skills.select')}</span>
                            </TableHead>
                        )}
                        <TableHead className="w-[40%]">{t('skills.skill')}</TableHead>
                        <TableHead>{t('skills.location')}</TableHead>
                        <TableHead>{t('skills.files')}</TableHead>
                        <TableHead>{t('skills.usedBy')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {list.map((skill) => (
                        <SkillRow
                            key={skill.key}
                            skill={skill}
                            agents={agents.data?.agents ?? []}
                            duplicates={duplicates.get(duplicateKey(skill))?.length ?? 0}
                            canMerge={canEdit}
                            selectable={canEdit}
                            picked={picked.has(skill.key)}
                            onPick={(on) =>
                                setPicked((current) => {
                                    const next = new Set(current);
                                    if (on) next.add(skill.key);
                                    else next.delete(skill.key);
                                    return next;
                                })
                            }
                        />
                    ))}
                </TableBody>
            </Table>
        );
    } else if (catalog.skillsQuery.isError) {
        content = <LoadFailed onRetry={() => void catalog.skillsQuery.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
            </div>
        );
    }

    const count = (location: CatalogSkill['location']) =>
        all === undefined ? undefined : all.filter((skill) => skill.location === location).length;

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('skills.heading')}</h1>
                    <p className="text-muted-foreground">{t('skills.intro')}</p>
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
                        loading={scanning}
                        loadingLabel={t('skills.refreshing')}
                        onClick={() => {
                            setRefreshed(null);
                            refresh.mutate({}, { onSuccess: setRefreshed });
                        }}
                    >
                        <RefreshCw aria-hidden="true" className="size-3.5!" />
                        {t('skills.refresh')}
                    </Button>
                    <Button
                        type="button"
                        variant="secondary"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(SkillStart.Import)}
                    >
                        <Upload aria-hidden="true" className="size-3.5!" />
                        {t('skills.import')}
                    </Button>
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(SkillStart.Blank)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('skills.new')}
                    </Button>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl
                    legend={t('skills.location')}
                    legendHidden
                    value={filter}
                    onValueChange={(value) => setFilter(isFilter(value) ? value : Filter.All)}
                    options={[
                        { value: Filter.All, label: t('skills.filterAll'), count: all?.length },
                        {
                            value: Filter.Landed,
                            label: t('skills.filterLanded'),
                            count: count('landed'),
                        },
                        {
                            value: Filter.Repo,
                            label: t('skills.filterRepo'),
                            count: count('repo'),
                        },
                        {
                            value: Filter.Global,
                            label: t('skills.filterGlobal'),
                            count: count('global'),
                        },
                        {
                            value: Filter.Duplicates,
                            label: t('skills.filterDuplicates'),
                            count:
                                all === undefined
                                    ? undefined
                                    : all.filter((skill) => isDuplicate(skill)).length,
                        },
                    ]}
                />
                <div className="relative min-w-56 flex-1 sm:max-w-72">
                    <label htmlFor={searchId} className="sr-only">
                        {t('skills.search')}
                    </label>
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        id={searchId}
                        type="search"
                        value={query}
                        placeholder={t('skills.search')}
                        autoComplete="off"
                        className="ps-8"
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>
                <p role="status" className="text-small text-muted-foreground">
                    {refreshStatus}
                </p>
                {canEdit && copyable.length > 0 && (
                    <Button
                        type="button"
                        size="sm"
                        className="ms-auto"
                        loading={copy.isPending}
                        loadingLabel={t('copyToLanded.copying', {
                            done: copied,
                            count: copyable.length,
                        })}
                        onClick={() => void copyPicked()}
                    >
                        <Copy aria-hidden="true" className="size-3.5!" />
                        {t('copyToLanded.bulk', { count: copyable.length })}
                    </Button>
                )}
            </div>
            {content}
            <p className="flex gap-2 text-small text-muted-foreground">
                <Info aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                <span>
                    <Trans t={t} i18nKey="skills.note" components={{ code: <Code /> }} />
                </span>
            </p>
            {canEdit && (
                <NewSkillDialog
                    workspaceId={workspaceId}
                    open={creating !== null}
                    onOpenChange={(open) => {
                        if (!open) setCreating(null);
                    }}
                    initialStart={creating ?? SkillStart.Import}
                    takenFolders={takenFolders}
                    onShowRepoSkills={() => setFilter(Filter.Repo)}
                    onCreated={(skill) =>
                        void navigate({ to: '/skills/$skillId', params: { skillId: skill.id } })
                    }
                    onCreatedInRepo={({ repositoryId, folder }) => {
                        void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
                        void navigate({
                            to: '/skills/repo/$repositoryId/$folder',
                            params: { repositoryId, folder },
                        });
                    }}
                />
            )}
        </div>
    );
}

interface SkillRowProps {
    readonly skill: CatalogSkill;
    readonly agents: readonly Agent[];
    /** How many skills share its folder name, itself included; 0 when none does. */
    readonly duplicates: number;
    /** Whether "Merge…" is offered for duplicates (an Owner or an Admin). */
    readonly canMerge: boolean;
    /** A Repo or Global skill can be picked to copy to Landed. */
    readonly selectable: boolean;
    readonly picked: boolean;
    readonly onPick: (picked: boolean) => void;
}

/** One skill: its book, its name (the row's link) and "when to use it", location, files, agents. */
function SkillRow({
    skill,
    agents,
    duplicates,
    canMerge,
    selectable,
    picked,
    onPick,
}: SkillRowProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const files = skill.files.length;
    const scripts = skill.files.filter(
        ({ path, executable }) => executable || isScript(path),
    ).length;
    const usedBy = usersOf(skill, agents);
    const link =
        skill.location === 'landed' ? (
            <Link to="/skills/$skillId" params={{ skillId: skill.skill.id }}>
                {skill.name}
            </Link>
        ) : skill.location === 'repo' ? (
            <Link
                to="/skills/repo/$repositoryId/$folder"
                params={{ repositoryId: skill.repositoryId, folder: skill.folder }}
            >
                {skill.name}
            </Link>
        ) : (
            <Link
                to="/skills/global/$workerId/$folder"
                params={{ workerId: skill.workerId, folder: skill.folder }}
            >
                {skill.name}
            </Link>
        );
    return (
        <TableRow>
            {selectable && (
                <TableCell>
                    {skill.location !== 'landed' && (
                        <input
                            type="checkbox"
                            checked={picked}
                            aria-label={t('skills.pick', { name: skill.name })}
                            onChange={(event) => onPick(event.target.checked)}
                            className={`${NATIVE_CHOICE} relative z-10`}
                        />
                    )}
                </TableCell>
            )}
            <TableCell>
                <span className="flex items-center gap-3">
                    <SkillIcon />
                    <span className="flex min-w-0 flex-col">
                        <TableRowLink asChild>{link}</TableRowLink>
                        {skill.description && (
                            <span className="line-clamp-1 text-small text-muted-foreground">
                                {skill.description}
                            </span>
                        )}
                    </span>
                </span>
            </TableCell>
            <TableCell label={t('skills.location')}>
                <span className="flex flex-wrap items-center gap-1.5">
                    <SkillLocationBadge skill={skill} />
                    {skill.location === 'repo' && skill.change && (
                        <ChangeBadge change={skill.change} />
                    )}
                    {duplicates > 0 && (
                        <Badge icon={<Files />}>
                            {t('skills.duplicates', { count: duplicates })}
                        </Badge>
                    )}
                    {duplicates > 0 && canMerge && (
                        <Link
                            to="/skills/merge/$folder"
                            params={{ folder: duplicateKey(skill) }}
                            className="relative z-10 text-small text-link underline underline-offset-3"
                            aria-label={t('skills.mergeLabel', { folder: skill.folder })}
                        >
                            {t('skills.merge')}
                        </Link>
                    )}
                </span>
            </TableCell>
            <TableCell label={t('skills.files')}>
                {scripts > 0
                    ? t('skills.filesWithScripts', { count: scripts, files })
                    : t('skills.filesCount', { count: files })}
            </TableCell>
            <TableCell label={t('skills.usedBy')}>
                {skill.location === 'global' ? (
                    <span className="text-muted-foreground">{t('skills.notAssignable')}</span>
                ) : usedBy.length > 0 ? (
                    usedBy.map((agent) => agent.name).join(', ')
                ) : (
                    <span className="text-muted-foreground">{t('skills.nobody')}</span>
                )}
            </TableCell>
        </TableRow>
    );
}
