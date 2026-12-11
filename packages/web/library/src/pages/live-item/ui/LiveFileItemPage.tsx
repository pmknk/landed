import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    globalPathOf,
    repoPathOf,
    type ItemKey,
    type ReadItemTarget,
    type RepoWriteResult,
} from '@landed/contracts';
import { Alert, AlertDescription, Button, Markdown } from '@landed/design-system';
import {
    COMMON_NAMESPACE,
    useAnnounce,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { Pencil, RefreshCw, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { AgentIcon } from '../../../entities/agent';
import { InstructionIcon } from '../../../entities/instruction';
import {
    LIBRARY_INDEX_ROOT,
    changeOf,
    pendingChangeOf,
    skillIndexQueries,
    useFileItemCatalog,
    useRefreshSkillIndex,
    type FileItemKind,
} from '../../../entities/skill';
import { useRepoWorkerPicker } from '../../../entities/test-run';
import { RepoFileEditor } from '../../../features/edit-repo-file';
import { RemoveFromRepoButton } from '../../../features/remove-from-repo';
import {
    TransferFileButtons,
    readItemOnce,
    useFileIo,
    useLandedFiles,
} from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import { ChangeCard } from '../../../shared/ui/ChangeCard';
import { Code } from '../../../shared/ui/Code';
import { LocationBadge } from '../../../shared/ui/LocationBadge';
import { RailCard } from '../../../shared/ui/RailCard';

/** A Repo or Global agent or instruction file. */
export type FileItemTarget =
    | {
          readonly kind: FileItemKind;
          readonly location: 'repo';
          readonly repositoryId: string;
          readonly name: string;
      }
    | {
          readonly kind: FileItemKind;
          readonly location: 'global';
          readonly workerId: string;
          readonly name: string;
      };

export interface LiveFileItemPageProps {
    readonly workspaceId: string;
    readonly target: FileItemTarget;
}

/** The list page and the live page's path, by kind. */
const LIST_PATH = { agent: '/agents', instruction: '/instructions' } as const;

/**
 * `/agents/repo/$repositoryId/$name`, `/agents/global/$workerId/$name` (and the same under
 * `/instructions`): an agent or instruction file of a repository or a machine, read live on a
 * worker that has it — a Repo file from the main branch, or its `landed/*` branch while a
 * change waits in a pull request ("Pending in PR #N") — and rendered as Markdown with its
 * frontmatter. With no such worker online it says so and shows what the last scan read.
 * An Owner or an Admin edits a Repo file and saves it as a pull request, deletes it through
 * one, and copies or moves it to Landed, another repository or a machine's `~/.claude`.
 */
export function LiveFileItemPage({ workspaceId, target }: LiveFileItemPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const canEdit = useCanEditLibrary();
    const queryClient = useQueryClient();
    const item = { kind: target.kind, name: target.name } as ItemKey;
    const catalog = useFileItemCatalog(workspaceId, target.kind);
    const io = useFileIo(workspaceId, target.kind, useLandedFiles(workspaceId, target.kind));
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const pickWorker = useRepoWorkerPicker(workspaceId);
    const refresh = useRefreshSkillIndex(workspaceId);
    const placeId = target.location === 'repo' ? target.repositoryId : target.workerId;
    const change =
        target.location === 'repo'
            ? changeOf(catalog.changes, target.repositoryId, item)
            : undefined;
    const pending =
        target.location === 'repo'
            ? pendingChangeOf(catalog.changes, target.repositoryId, item)
            : undefined;
    const row = catalog.rows?.find(
        (one) =>
            one.location === target.location &&
            one.placeId === placeId &&
            one.item.name === target.name,
    );
    const copy = io.copies?.find((one) => one.location !== 'landed' && one.key === row?.key);
    const workerId =
        target.location === 'repo'
            ? pickWorker(target.repositoryId, pending?.workerId)
            : ((workers.data?.workers ?? []).find(
                  (one) => one.id === target.workerId && isOnline(one),
              )?.id ?? null);
    const readTarget: ReadItemTarget =
        target.location === 'repo'
            ? {
                  location: 'repo',
                  repositoryId: target.repositoryId,
                  item,
                  ...(pending?.op === 'put' ? { branch: pending.branch } : {}),
              }
            : { location: 'global', workerId: target.workerId, item };
    const live = useQuery({
        queryKey: ['live-item', workspaceId, readTarget, workerId],
        queryFn: () => readItemOnce(api, workspaceId, readTarget, workerId ?? ''),
        enabled: workerId !== null,
        staleTime: Infinity,
        retry: false,
    });
    const [editing, setEditing] = useState(false);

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

    const repository =
        target.location === 'repo'
            ? repositories.data?.repositories.find(({ id }) => id === target.repositoryId)
            : undefined;
    const placeName = row?.placeName ?? repository?.key ?? '';
    const kindLabel = t(`fileKind.${target.kind}`);
    const path = target.location === 'repo' ? repoPathOf(item) : `~/.claude/${globalPathOf(item)}`;
    const listPath = LIST_PATH[target.kind];
    const pagePath = `${listPath}/${target.location}/${placeId}/${target.name}`;
    useDocumentTitle(t('liveFile.title', { kind: kindLabel, name: target.name }));
    usePageBreadcrumb([
        {
            label: tCommon(
                target.kind === 'agent' ? 'workspaceNav.agents' : 'workspaceNav.instructions',
            ),
            to: listPath,
        },
        { label: target.name, to: pagePath },
    ]);

    const text =
        live.data?.text ?? (row && row.skipped === null && !row.pendingOnly ? row.content : null);
    const reading = live.isFetching;
    const offline = workerId === null && workers.data !== undefined;
    const icon =
        target.kind === 'agent' ? (
            <AgentIcon template={null} size="lg" />
        ) : (
            <InstructionIcon size="lg" />
        );

    function afterWrite(result: RepoWriteResult): void {
        void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
        void queryClient.invalidateQueries({ queryKey: ['live-item', workspaceId] });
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

    if (editing && target.location === 'repo' && live.data?.text != null) {
        return (
            <RepoFileEditor
                workspaceId={workspaceId}
                repositoryId={target.repositoryId}
                repositoryKey={placeName}
                mainBranch={repository?.mainBranch ?? 'main'}
                item={item}
                initial={live.data.text}
                readFrom={live.data.branch ?? repository?.mainBranch ?? 'main'}
                change={pending}
                workerId={workerId}
                icon={icon}
                onCancel={() => setEditing(false)}
                onSaved={(result) => {
                    afterWrite(result);
                    setEditing(false);
                }}
            />
        );
    }

    return (
        <div className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]">
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                {icon}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {t(
                            `liveFile.${target.location === 'repo' ? 'eyebrowRepo' : 'eyebrowGlobal'}.${target.kind}`,
                        )}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                            {target.name}
                        </h1>
                        <LocationBadge location={target.location} placeName={placeName} />
                        {pending && <ChangeBadge change={pending} />}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        disabled={workerId === null}
                        loading={reading}
                        loadingLabel={t('liveFile.reading')}
                        onClick={() => {
                            void live.refetch();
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
                                repositoryKey={placeName}
                                item={item}
                                workerId={workerId}
                                onRemoved={afterWrite}
                            />
                            <Button
                                type="button"
                                variant="secondary"
                                disabled={live.data?.text == null}
                                onClick={() => setEditing(true)}
                            >
                                <Pencil aria-hidden="true" className="size-3.5!" />
                                {t('live.edit')}
                            </Button>
                        </>
                    )}
                    {canEdit && (
                        <TransferFileButtons
                            workspaceId={workspaceId}
                            io={io}
                            copy={io.ready ? copy : undefined}
                            canMove={pending?.op !== 'remove'}
                        />
                    )}
                </div>
            </header>

            <div className="flex min-w-0 flex-col gap-4">
                <p className="text-small text-text-2">
                    {target.location === 'repo' ? (
                        <Trans
                            t={t}
                            i18nKey={`liveFile.repoText.${target.kind}`}
                            values={{
                                place: `${placeName}/${path}`,
                                branch: live.data?.branch ?? repository?.mainBranch ?? 'main',
                                commit: (live.data?.commit ?? row?.commit ?? '').slice(0, 7),
                            }}
                            components={{ code: <Code /> }}
                        />
                    ) : (
                        <Trans
                            t={t}
                            i18nKey={`liveFile.globalText.${target.kind}`}
                            values={{ place: path, worker: placeName }}
                            components={{ code: <Code /> }}
                        />
                    )}
                </p>
                {offline && (
                    <Alert variant="warn" role="alert" icon={<WifiOff aria-hidden="true" />}>
                        <AlertDescription>
                            <span>
                                <span className="font-semibold">{t('live.offline')}</span>{' '}
                                {t('liveFile.offlineText')}
                            </span>
                        </AlertDescription>
                    </Alert>
                )}
                {live.isError && (
                    <Alert variant="err" role="alert">
                        <AlertDescription className="[overflow-wrap:anywhere]">
                            {live.error instanceof Error ? live.error.message : t('failed')}
                        </AlertDescription>
                    </Alert>
                )}
                {live.data !== undefined && live.data.text === null && (
                    <Alert role="status">
                        <AlertDescription>
                            <Trans
                                t={t}
                                i18nKey="liveFile.gone"
                                values={{ path }}
                                components={{ code: <Code /> }}
                            />
                        </AlertDescription>
                    </Alert>
                )}
                {row === undefined && live.data === undefined && catalog.rows !== undefined && (
                    <Alert>
                        <AlertDescription>
                            {t('liveFile.notIndexed')}{' '}
                            <Link to={listPath} className="text-link underline underline-offset-3">
                                {t('liveFile.back', { kind: kindLabel })}
                            </Link>
                        </AlertDescription>
                    </Alert>
                )}
                <section
                    aria-label={t('skill.content', { path })}
                    aria-busy={reading}
                    className="min-h-40 rounded-box border border-line bg-surface px-5 py-4"
                >
                    {reading && live.data === undefined ? (
                        <div className="flex flex-col gap-2" role="status">
                            <p className="text-small text-muted-foreground">
                                {t('liveFile.reading')}
                            </p>
                            <span aria-hidden="true" className="m-skel h-5 w-2/3 rounded-box" />
                            <span aria-hidden="true" className="m-skel h-5 w-full rounded-box" />
                            <span aria-hidden="true" className="m-skel h-5 w-5/6 rounded-box" />
                        </div>
                    ) : text !== null ? (
                        <Markdown frontmatter frontmatterLabel={t('liveFile.frontmatter')}>
                            {text}
                        </Markdown>
                    ) : (
                        <p className="text-small text-muted-foreground">
                            {row?.skipped
                                ? t('liveFile.skipped', { reason: row.skipped })
                                : t('liveFile.noText')}
                        </p>
                    )}
                </section>
                {live.data === undefined && !reading && text !== null && (
                    <p className="text-small text-muted-foreground">{t('liveFile.fromIndex')}</p>
                )}
            </div>

            <aside aria-label={t('live.about')} className="flex min-w-0 flex-col gap-4">
                {change && <ChangeCard change={change} />}
                <RailCard title={t('live.about')}>
                    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-small">
                        <dt className="text-muted-foreground">{t('liveFile.path')}</dt>
                        <dd className="font-mono [overflow-wrap:anywhere]">{path}</dd>
                        <dt className="text-muted-foreground">{t('live.scanned')}</dt>
                        <dd>{row ? new Date(row.scannedAt).toLocaleString() : '—'}</dd>
                    </dl>
                </RailCard>
                <RailCard
                    title={t(
                        target.location === 'repo' ? 'liveFile.runsTitle' : 'live.globalTitle',
                    )}
                >
                    <p className="text-small text-text-2">
                        {t(`liveFile.runs.${target.location}.${target.kind}`, {
                            repository: placeName,
                        })}
                    </p>
                </RailCard>
            </aside>
        </div>
    );
}
