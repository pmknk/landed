import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    SKILL_FILE_NAME,
    type LiveSkill,
    type ReadSkillTarget,
    type RepoWriteResult,
    type SkillFile,
} from '@landed/contracts';
import { Alert, AlertDescription, Button } from '@landed/design-system';
import {
    COMMON_NAMESPACE,
    WorkspacePath,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { Bot, Copy, Pencil, RefreshCw, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    changeOf,
    LIBRARY_INDEX_ROOT,
    pendingChangeOf,
    skillIndexQueries,
    SkillIcon,
    SkillLocationBadge,
    useRefreshSkillIndex,
    useSkillCatalog,
    type GlobalCatalogSkill,
    type RepoCatalogSkill,
} from '../../../entities/skill';
import { RepoJobStatus, useLiveSkill, useRepoWorkerPicker } from '../../../entities/test-run';
import { CopyFailed, useCopyToLanded } from '../../../features/copy-to-landed';
import { RepoSkillEditor } from '../../../features/edit-skill';
import { RemoveFromRepoButton } from '../../../features/remove-from-repo';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { rawFolderOfLive } from '../../../shared/lib/item-files';
import { bytesOf } from '../../../shared/lib/skill-files';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import { ChangeCard } from '../../../shared/ui/ChangeCard';
import { Code } from '../../../shared/ui/Code';
import { RailCard } from '../../../shared/ui/RailCard';
import { BinaryFileView, TextFileView } from '../../../shared/ui/SkillFilePreview';
import { SkillFileTree, type TreeSelection } from '../../../shared/ui/SkillFileTree';

export interface LiveSkillPageProps {
    readonly workspaceId: string;
    /** The Repo or Global skill shown. */
    readonly target: ReadSkillTarget;
}

/**
 * `/skills/repo/$repositoryId/$folder` and `/skills/global/$workerId/$folder`: a Repo or
 * Global skill, read-only. Its files are read live on a worker that has them — a Repo skill
 * from its repository's main branch, a Global skill from its machine — with a loading state;
 * with no such worker online it says "Worker offline — can't open" and lists the files Landed
 * indexed. A file tree beside the selected file: Markdown rendered, code highlighted, binary
 * files downloadable and images previewed. "Copy to Landed" (Owner or Admin) makes a Landed
 * skill of it. An Owner or an Admin edits a Repo skill in the file tree editor and saves it as
 * a pull request from `landed/skill-<folder>`, or deletes it through one; while that pull
 * request is open the page shows the branch's version, "Pending in PR #N", and further edits
 * go to the same branch. Opening a skill with a waiting change reads its pull request's state
 * again; a merge reads the main branch again.
 */
export function LiveSkillPage({ workspaceId, target }: LiveSkillPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const queryClient = useQueryClient();
    const catalog = useSkillCatalog(workspaceId);
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const pickWorker = useRepoWorkerPicker(workspaceId);
    const item = { kind: 'skill' as const, name: target.folder };
    const change =
        target.location === 'repo'
            ? changeOf(catalog.changes, target.repositoryId, item)
            : undefined;
    const pending =
        target.location === 'repo'
            ? pendingChangeOf(catalog.changes, target.repositoryId, item)
            : undefined;
    // While a change waits in its pull request, its branch's version is the one shown.
    const readTarget: ReadSkillTarget =
        target.location === 'repo' && pending !== undefined && pending.op === 'put'
            ? { ...target, branch: pending.branch }
            : target;
    const [editing, setEditing] = useState<{
        skillMd: string;
        files: SkillFile[];
    } | null>(null);
    const [opening, setOpening] = useState(false);
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const repoWorker =
        target.location === 'repo' ? pickWorker(target.repositoryId, pending?.workerId) : null;
    const globalWorker =
        target.location === 'global'
            ? ((workers.data?.workers ?? []).find(
                  (one) => one.id === target.workerId && isOnline(one),
              )?.id ?? null)
            : null;
    const workerId = target.location === 'repo' ? repoWorker : globalWorker;
    const live = useLiveSkill(workspaceId, readTarget, workerId);
    const refresh = useRefreshSkillIndex(workspaceId);
    // A waiting change's pull request is read again once, when the page opens.
    const statusRead = useRef(false);
    useEffect(() => {
        if (statusRead.current || pending === undefined || target.location !== 'repo') return;
        statusRead.current = true;
        refresh.mutate(
            { repositoryId: target.repositoryId },
            {
                onSuccess: () =>
                    setTimeout(
                        () => void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT }),
                        4_000,
                    ),
            },
        );
    }, [pending, target, refresh, queryClient]);
    const copy = useCopyToLanded(workspaceId);
    const [selected, setSelected] = useState<TreeSelection | null>({
        kind: 'file',
        path: SKILL_FILE_NAME,
    });

    const entry: RepoCatalogSkill | GlobalCatalogSkill | undefined =
        target.location === 'repo'
            ? catalog.repo.find(
                  (one) => one.repositoryId === target.repositoryId && one.folder === target.folder,
              )
            : catalog.global.find(
                  (one) => one.workerId === target.workerId && one.folder === target.folder,
              );
    const name = entry?.name ?? target.folder;
    const repositoryKey = entry?.location === 'repo' ? entry.repositoryKey : '';
    const indexedCommit = entry?.location === 'repo' ? entry.row.commit : '';
    const path =
        target.location === 'repo'
            ? `/skills/repo/${target.repositoryId}/${target.folder}`
            : `/skills/global/${target.workerId}/${target.folder}`;
    useDocumentTitle(t('skill.title', { name }));
    usePageBreadcrumb([
        { label: tCommon('workspaceNav.skills'), to: WorkspacePath.Skills },
        { label: name, to: path },
    ]);

    const usedBy =
        target.location === 'repo'
            ? (agents.data?.agents ?? []).filter((agent) =>
                  agent.skills.some(
                      (ref) =>
                          ref.kind === 'repo' &&
                          ref.repositoryId === target.repositoryId &&
                          ref.folder === target.folder,
                  ),
              )
            : [];
    const skill: LiveSkill | null = live.skill;
    const offline = workerId === null && skill === null && workers.data !== undefined;
    const reading =
        live.state.kind === 'running' ||
        (workerId !== null && live.state.kind === 'idle' && skill === null);
    const files =
        skill?.files.map(({ path: file, size, text, executable }) => ({
            path: file,
            size,
            binary: text === null,
            executable,
        })) ??
        entry?.files ??
        [];
    const liveFile =
        selected?.kind === 'file'
            ? skill?.files.find((one) => one.path === selected.path)
            : undefined;

    async function startEditing(): Promise<void> {
        if (skill === null || opening) return;
        setOpening(true);
        try {
            setEditing(await rawFolderOfLive(api, workspaceId, skill));
        } catch {
            announce(t('failed'), { snackbar: 'err' });
        } finally {
            setOpening(false);
        }
    }

    function afterWrite(result: RepoWriteResult): void {
        void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
        const number = result.pr?.number;
        announce(
            !result.pushed
                ? t('repoEdit.nothing')
                : number != null
                  ? t(result.removed ? 'removeFromRepo.done' : 'repoEdit.saved', { number })
                  : t('repoEdit.pushed', { branch: result.branch }),
            { snackbar: result.pushed ? 'ok' : 'err' },
        );
    }

    if (editing !== null && target.location === 'repo') {
        const repository = repositories.data?.repositories.find(
            ({ id }) => id === target.repositoryId,
        );
        return (
            <RepoSkillEditor
                workspaceId={workspaceId}
                repositoryId={target.repositoryId}
                repositoryKey={repositoryKey}
                mainBranch={repository?.mainBranch ?? 'main'}
                folder={target.folder}
                initial={editing}
                readFrom={skill?.branch ?? repository?.mainBranch ?? 'main'}
                change={pending}
                workerId={repoWorker}
                onCancel={() => setEditing(null)}
                onSaved={(result) => {
                    afterWrite(result);
                    setEditing(null);
                }}
            />
        );
    }

    async function copyToLanded(): Promise<void> {
        if (skill === null) return;
        try {
            const [made] = await copy.mutateAsync({
                sources: [{ live: skill }],
                takenFolders: new Set(catalog.landed.map(({ folder }) => folder)),
            });
            if (made === undefined) return;
            announce(t('copyToLanded.copied', { count: 1 }), { snackbar: 'ok' });
            void navigate({ to: '/skills/$skillId', params: { skillId: made.id } });
        } catch (error) {
            announce(
                error instanceof CopyFailed && error.reason === 'invalid'
                    ? t('copyToLanded.invalid')
                    : t('copyToLanded.failed'),
                { snackbar: 'err' },
            );
        }
    }

    return (
        <div className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]">
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                <SkillIcon size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {target.location === 'repo'
                            ? t('live.eyebrowRepo')
                            : t('live.eyebrowGlobal')}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                            {name}
                        </h1>
                        {entry && <SkillLocationBadge skill={entry} />}
                        {pending && <ChangeBadge change={pending} />}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        disabled={workerId === null}
                        loading={reading}
                        loadingLabel={t('live.reading')}
                        onClick={() => {
                            live.start();
                            refresh.mutate(
                                target.location === 'repo'
                                    ? { repositoryId: target.repositoryId }
                                    : { workerId: target.workerId },
                                {
                                    onSuccess: () =>
                                        setTimeout(
                                            () =>
                                                void queryClient.invalidateQueries({
                                                    queryKey: LIBRARY_INDEX_ROOT,
                                                }),
                                            4_000,
                                        ),
                                },
                            );
                        }}
                    >
                        <RefreshCw aria-hidden="true" className="size-3.5!" />
                        {t('live.readAgain')}
                    </Button>
                    {target.location === 'repo' && canEdit && pending?.op !== 'remove' && (
                        <>
                            <RemoveFromRepoButton
                                workspaceId={workspaceId}
                                repositoryId={target.repositoryId}
                                repositoryKey={repositoryKey}
                                item={item}
                                workerId={repoWorker}
                                onRemoved={afterWrite}
                            />
                            <Button
                                type="button"
                                variant="secondary"
                                disabled={skill === null}
                                loading={opening}
                                loadingLabel={t('repoEdit.opening')}
                                onClick={() => void startEditing()}
                            >
                                <Pencil aria-hidden="true" className="size-3.5!" />
                                {t('live.edit')}
                            </Button>
                        </>
                    )}
                    {canEdit && (
                        <Button
                            type="button"
                            disabled={skill === null}
                            loading={copy.isPending}
                            loadingLabel={t('copyToLanded.copying', { done: 0, count: 1 })}
                            onClick={() => void copyToLanded()}
                        >
                            <Copy aria-hidden="true" className="size-3.5!" />
                            {t('copyToLanded.one')}
                        </Button>
                    )}
                </div>
            </header>

            <div className="flex min-w-0 flex-col gap-4">
                <p className="text-small text-text-2">
                    {target.location === 'repo' ? (
                        <Trans
                            t={t}
                            i18nKey="live.repoText"
                            values={{
                                place: `${repositoryKey}/.claude/skills/${target.folder}`,
                                branch: skill?.branch ?? 'main',
                                commit: (skill?.commit ?? indexedCommit).slice(0, 7),
                            }}
                            components={{ code: <Code /> }}
                        />
                    ) : (
                        <Trans
                            t={t}
                            i18nKey="live.globalText"
                            values={{
                                place: `~/.claude/skills/${target.folder}`,
                                worker: entry?.location === 'global' ? entry.workerName : '',
                            }}
                            components={{ code: <Code /> }}
                        />
                    )}
                </p>
                {offline && (
                    <Alert variant="warn" role="alert" icon={<WifiOff aria-hidden="true" />}>
                        <AlertDescription>
                            <span>
                                <span className="font-semibold">{t('live.offline')}</span>{' '}
                                {t('live.offlineText')}
                            </span>
                        </AlertDescription>
                    </Alert>
                )}
                {(live.state.kind === 'failed' || live.state.kind === 'startFailed') && (
                    <RepoJobStatus state={live.state} workingLabel={t('live.reading')} />
                )}
                {entry === undefined && skill === null && catalog.indexQuery.data !== undefined && (
                    <Alert>
                        <AlertDescription>
                            {t('live.notIndexed')}{' '}
                            <Link to="/skills" className="text-link underline underline-offset-3">
                                {t('live.backToSkills')}
                            </Link>
                        </AlertDescription>
                    </Alert>
                )}
                <div className="grid overflow-hidden rounded-box border border-line md:grid-cols-[17rem_minmax(0,1fr)]">
                    <div className="border-b border-line bg-surface md:border-e md:border-b-0">
                        <div className="max-h-[36rem] overflow-auto p-2">
                            <SkillFileTree
                                rootName={target.folder}
                                files={files}
                                selected={selected}
                                onSelect={setSelected}
                            />
                        </div>
                    </div>
                    <div className="flex min-w-0 flex-col gap-3 p-4" aria-busy={reading}>
                        {reading && skill === null && (
                            <div className="flex flex-col gap-2" role="status">
                                <p className="text-small text-muted-foreground">
                                    {live.state.kind === 'running' && live.state.statusLine
                                        ? live.state.statusLine
                                        : t('live.reading')}
                                </p>
                                <span aria-hidden="true" className="m-skel h-5 w-2/3 rounded-box" />
                                <span
                                    aria-hidden="true"
                                    className="m-skel h-5 w-full rounded-box"
                                />
                                <span aria-hidden="true" className="m-skel h-5 w-5/6 rounded-box" />
                            </div>
                        )}
                        {skill === null && !reading && selected?.kind === 'file' && (
                            <p className="text-small text-muted-foreground">
                                {t('live.onlyIndexed')}
                            </p>
                        )}
                        {selected?.kind === 'folder' && (
                            <p className="font-mono text-mono-sm">
                                {selected.path === ''
                                    ? `${target.folder}/`
                                    : `${target.folder}/${selected.path}/`}
                            </p>
                        )}
                        {liveFile !== undefined && (
                            <>
                                <p className="flex flex-wrap items-center gap-2 font-mono text-mono-sm">
                                    {liveFile.path}
                                    {liveFile.executable && (
                                        <span className="rounded-[4px] bg-muted-bg px-1.5 font-sans text-caption text-text-2">
                                            {t('tree.isExecutable')}
                                        </span>
                                    )}
                                </p>
                                {liveFile.text !== null ? (
                                    <TextFileView
                                        path={liveFile.path}
                                        text={liveFile.text}
                                        label={t('skill.content', { path: liveFile.path })}
                                    />
                                ) : (
                                    <BinaryFileView
                                        key={liveFile.path}
                                        workspaceId={workspaceId}
                                        path={liveFile.path}
                                        size={liveFile.size}
                                        source={bytesOf(liveFile.base64 ?? '')}
                                    />
                                )}
                            </>
                        )}
                    </div>
                </div>
                {skill !== null && skill.skipped.length > 0 && (
                    <p className="text-small text-warn-text">
                        {t('live.skipped', {
                            files: skill.skipped
                                .map(({ path: file, reason }) => `${file} (${t(`skip.${reason}`)})`)
                                .join(', '),
                        })}
                    </p>
                )}
            </div>

            <aside aria-label={t('live.about')} className="flex min-w-0 flex-col gap-4">
                {change && <ChangeCard change={change} />}
                <RailCard title={t('live.about')}>
                    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-small">
                        <dt className="text-muted-foreground">{t('skill.whenToUse')}</dt>
                        <dd className="[overflow-wrap:anywhere]">{entry?.description || '—'}</dd>
                        <dt className="text-muted-foreground">{t('skill.folderName')}</dt>
                        <dd className="font-mono">{target.folder}</dd>
                        <dt className="text-muted-foreground">{t('live.scanned')}</dt>
                        <dd>{entry ? new Date(entry.row.scannedAt).toLocaleString() : '—'}</dd>
                    </dl>
                </RailCard>
                {target.location === 'repo' ? (
                    <RailCard title={t('skill.usedBy')}>
                        <p className="text-small text-muted-foreground">
                            {t('live.repoRuns', { repository: repositoryKey })}
                        </p>
                        {usedBy.length > 0 ? (
                            <ul className="flex flex-col gap-2">
                                {usedBy.map((agent) => (
                                    <li key={agent.id} className="flex items-center gap-2">
                                        <Bot aria-hidden="true" className="size-4 text-warn-text" />
                                        <Link
                                            to="/agents/$agentId"
                                            params={{ agentId: agent.id }}
                                            className="text-link underline underline-offset-3"
                                        >
                                            {agent.name}
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="text-small text-muted-foreground">
                                {t('skill.usedByEmpty')}
                            </p>
                        )}
                    </RailCard>
                ) : (
                    <RailCard title={t('live.globalTitle')}>
                        <p className="text-small text-text-2">{t('live.globalNote')}</p>
                    </RailCard>
                )}
            </aside>
        </div>
    );
}
