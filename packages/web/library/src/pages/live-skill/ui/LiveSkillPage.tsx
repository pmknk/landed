import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { SKILL_FILE_NAME, type LiveSkill, type ReadSkillTarget } from '@landed/contracts';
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
import { Bot, Copy, GitPullRequest, RefreshCw, WifiOff } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    SkillIcon,
    SkillLocationBadge,
    useRefreshSkillIndex,
    useSkillCatalog,
    type GlobalCatalogSkill,
    type RepoCatalogSkill,
} from '../../../entities/skill';
import { RepoJobStatus, useLiveSkill, useOnlineWorkerFor } from '../../../entities/test-run';
import { CopyFailed, useCopyToLanded } from '../../../features/copy-to-landed';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { bytesOf } from '../../../shared/lib/skill-files';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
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
 * skill of it; a Repo skill shows "Edit in repository" as coming next.
 */
export function LiveSkillPage({ workspaceId, target }: LiveSkillPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const editSoonId = useId();
    const catalog = useSkillCatalog(workspaceId);
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const repoWorker = useOnlineWorkerFor(
        workspaceId,
        target.location === 'repo' ? target.repositoryId : null,
    );
    const globalWorker =
        target.location === 'global'
            ? ((workers.data?.workers ?? []).find(
                  (one) => one.id === target.workerId && isOnline(one),
              )?.id ?? null)
            : null;
    const workerId = target.location === 'repo' ? repoWorker : globalWorker;
    const live = useLiveSkill(workspaceId, target, workerId);
    const refresh = useRefreshSkillIndex(workspaceId);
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
                            );
                        }}
                    >
                        <RefreshCw aria-hidden="true" className="size-3.5!" />
                        {t('live.readAgain')}
                    </Button>
                    {target.location === 'repo' && (
                        <>
                            <Button
                                type="button"
                                variant="secondary"
                                disabled
                                aria-describedby={editSoonId}
                            >
                                <GitPullRequest aria-hidden="true" className="size-3.5!" />
                                {t('live.editInRepo')}
                            </Button>
                            <span id={editSoonId} className="sr-only">
                                {t('live.editInRepoSoon')}
                            </span>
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
