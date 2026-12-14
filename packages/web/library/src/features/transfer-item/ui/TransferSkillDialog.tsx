import { useQuery } from '@tanstack/react-query';
import { changeBranchOf, type Agent, type ItemFile, type SkillRef } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { BookOpen, GitBranch, Laptop } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { skillIndexQueries, type CatalogSkill } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { freeName } from '../../../shared/lib/slug';
import { ChoiceCard } from '../../../shared/ui/ChoiceCard';
import { Code } from '../../../shared/ui/Code';
import { TransferFailed, useSkillIo, type WriteOutcome } from '../api/skill-io';
import { comparePaths } from '../model/file-compare';
import {
    itemPathAt,
    placeLabel,
    placeOfSkill,
    samePlace,
    type ItemPlace,
} from '../model/item-place';
import { FileDiffList } from './FileDiffList';

/** Copy leaves the skill where it is; Move removes it there once the copy is written. */
export type TransferMode = 'copy' | 'move';

/** Where a transfer wrote the skill. */
export interface TransferDone {
    readonly place: ItemPlace;
    readonly folder: string;
    readonly outcome: WriteOutcome;
    /** Move only: whether the skill was removed where it was (a Landed one agents use stays). */
    readonly removed: boolean;
}

export interface TransferSkillDialogProps {
    readonly workspaceId: string;
    readonly skill: CatalogSkill;
    readonly mode: TransferMode;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** "Copy into Landed": Landed is the only target, so no place is offered. */
    readonly toLanded?: boolean;
    readonly onDone: (done: TransferDone) => void;
}

type TargetKind = 'landed' | 'repo' | 'global';

/** What happens to the agents that list a Landed skill moved out. */
type AgentsChoice = 'repoint' | 'keep';

type Step =
    | { readonly kind: 'target' }
    | { readonly kind: 'reading' }
    | {
          readonly kind: 'conflict';
          readonly files: readonly ItemFile[];
          readonly existing: readonly ItemFile[];
      }
    | {
          readonly kind: 'confirm';
          readonly files: readonly ItemFile[];
          readonly folder: string;
          readonly overwrite: boolean;
      }
    | { readonly kind: 'working'; readonly line: string };

/**
 * "Copy to…" and "Move to…" for any skill: pick Landed, a repository or a machine's
 * `~/.claude` (an opted-in worker); the whole folder is read and, when the target has a folder
 * of that name, the two are compared file by file — overwrite it, copy under `<folder>-2`, or
 * cancel. A last step says exactly what will be written and removed, naming the worker and the
 * path for `~/.claude`; a Landed skill that agents use and is moved out is kept, or the agents
 * are pointed at the new Repo skill. Writes into a repository and removals from one are pull
 * requests from `landed/skill-<folder>`.
 */
export function TransferSkillDialog({ open, onOpenChange, ...props }: TransferSkillDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[44rem] gap-0 p-0">
                {open && <TransferBody {...props} close={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function TransferBody({
    workspaceId,
    skill,
    mode,
    onDone,
    toLanded = false,
    close,
}: Omit<TransferSkillDialogProps, 'open' | 'onOpenChange'> & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const io = useSkillIo(workspaceId);
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const source = placeOfSkill(skill);
    const repoChoices = (repositories.data?.repositories ?? []).filter(
        (repository) => !(source.location === 'repo' && source.repositoryId === repository.id),
    );
    const workerChoices = io.workers.filter(
        (worker) =>
            worker.showGlobalSkills &&
            !(source.location === 'global' && source.workerId === worker.id),
    );
    const firstKind: TargetKind = source.location === 'landed' ? 'repo' : 'landed';
    const [kind, setKind] = useState<TargetKind>(firstKind);
    const [repositoryId, setRepositoryId] = useState('');
    const [workerId, setWorkerId] = useState('');
    const [step, setStep] = useState<Step>({ kind: 'target' });
    const [renamed, setRenamed] = useState(false);
    const [agentsChoice, setAgentsChoice] = useState<AgentsChoice>('keep');
    const [error, setError] = useState<string | null>(null);
    const errorRef = useRef<HTMLDivElement>(null);
    const radios = useId();
    const repoLabel = useId();
    const workerLabel = useId();
    const conflictName = useId();
    const agentsName = useId();
    useEffect(() => {
        if (error !== null) errorRef.current?.focus();
    }, [error]);

    const chosenRepo = repoChoices.find(({ id }) => id === repositoryId) ?? repoChoices[0];
    const chosenWorker = workerChoices.find(({ id }) => id === workerId) ?? workerChoices[0];
    const target: ItemPlace | null =
        kind === 'landed'
            ? { location: 'landed' }
            : kind === 'repo'
              ? chosenRepo
                  ? {
                        location: 'repo',
                        repositoryId: chosenRepo.id,
                        repositoryKey: chosenRepo.key,
                    }
                  : null
              : chosenWorker
                ? { location: 'global', workerId: chosenWorker.id, workerName: chosenWorker.name }
                : null;
    const sourceLabel = placeLabel(source, t('location.landed'));
    const targetLabel = target === null ? '' : placeLabel(target, t('location.landed'));
    const users: Agent[] =
        skill.location === 'landed'
            ? (agents.data?.agents ?? []).filter((agent) =>
                  agent.skills.some(
                      (ref) => ref.kind === 'landed' && ref.skillId === skill.skill.id,
                  ),
              )
            : [];

    const failure = (caught: unknown): string =>
        caught instanceof TransferFailed
            ? caught.reason === 'offline'
                ? t('transfer.offline')
                : caught.reason === 'invalid'
                  ? t('transfer.invalid')
                  : caught.message
            : caught instanceof Error
              ? caught.message
              : t('failed');

    async function next(): Promise<void> {
        if (target === null || samePlace(target, source)) return;
        setError(null);
        setStep({ kind: 'reading' });
        try {
            const files = await io.read(skill);
            const folder = io.folderFor(target, skill.folder);
            const existing = io.existingAt(target, folder);
            if (existing === undefined) {
                setStep({ kind: 'confirm', files, folder, overwrite: false });
                return;
            }
            setStep({ kind: 'conflict', files, existing: await io.read(existing) });
        } catch (caught) {
            setStep({ kind: 'target' });
            setError(failure(caught));
        }
    }

    function resolveConflict(files: readonly ItemFile[]): void {
        if (target === null) return;
        const folder = io.folderFor(target, skill.folder);
        setStep({
            kind: 'confirm',
            files,
            folder: renamed ? freeName(folder, io.takenAt(target)) : folder,
            overwrite: !renamed,
        });
    }

    async function run(files: readonly ItemFile[], folder: string): Promise<void> {
        if (target === null) return;
        setError(null);
        const onStatus = (line: string) => setStep({ kind: 'working', line });
        setStep({ kind: 'working', line: t('transfer.writing', { place: targetLabel }) });
        let outcome: WriteOutcome;
        try {
            const existed = io.existingAt(target, folder) !== undefined;
            outcome = await io.write(
                target,
                folder,
                files,
                {
                    title: t(existed ? 'transfer.commitUpdate' : 'transfer.commitAdd', { folder }),
                    body: t('transfer.prBody', {
                        folder,
                        from: itemPathAt(source, { kind: 'skill', name: skill.folder }),
                    }),
                },
                onStatus,
            );
        } catch (caught) {
            void io.invalidate();
            setStep({ kind: 'confirm', files, folder, overwrite: false });
            setError(failure(caught));
            return;
        }
        let removed = false;
        if (mode === 'move') {
            const keep = skill.location === 'landed' && users.length > 0 && agentsChoice === 'keep';
            try {
                if (skill.location === 'landed' && users.length > 0 && agentsChoice === 'repoint') {
                    if (target.location !== 'repo') throw new TransferFailed('failed');
                    setStep({ kind: 'working', line: t('transfer.repointing') });
                    const to: SkillRef = {
                        kind: 'repo',
                        repositoryId: target.repositoryId,
                        folder,
                    };
                    await io.repoint(users, { kind: 'landed', skillId: skill.skill.id }, to);
                }
                if (!keep) {
                    setStep({
                        kind: 'working',
                        line: t('transfer.removing', { place: sourceLabel }),
                    });
                    await io.remove(
                        skill,
                        {
                            title: t('transfer.commitRemove', { folder: skill.folder }),
                            body: t('transfer.prRemoveBody', {
                                folder: skill.folder,
                                to: itemPathAt(target, { kind: 'skill', name: folder }),
                            }),
                        },
                        onStatus,
                    );
                    removed = true;
                }
            } catch (caught) {
                void io.invalidate();
                setStep({ kind: 'target' });
                setError(t('transfer.removeFailed', { reason: failure(caught) }));
                return;
            }
        }
        await io.invalidate();
        onDone({ place: target, folder, outcome, removed });
        close();
    }

    const title = toLanded
        ? t('groups.copyInto.title', { name: skill.name })
        : t(mode === 'copy' ? 'transfer.copyTitle' : 'transfer.moveTitle', { name: skill.name });
    const working = step.kind === 'working' || step.kind === 'reading';

    return (
        <>
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{title}</DialogTitle>
                <DialogDescription>
                    <Trans
                        t={t}
                        i18nKey={
                            toLanded
                                ? 'groups.copyInto.text'
                                : mode === 'copy'
                                  ? 'transfer.copyText'
                                  : 'transfer.moveText'
                        }
                        values={{
                            path: itemPathAt(source, { kind: 'skill', name: skill.folder }),
                        }}
                        components={{ code: <Code /> }}
                    />
                </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                {(step.kind === 'target' || step.kind === 'reading') && !toLanded && (
                    <fieldset
                        className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
                        disabled={working}
                    >
                        <legend className="mb-2.5 font-medium">{t('transfer.to')}</legend>
                        <div className="grid gap-2.5 sm:grid-cols-3">
                            {source.location !== 'landed' && (
                                <ChoiceCard
                                    name={radios}
                                    value="landed"
                                    checked={kind === 'landed'}
                                    onChoose={() => setKind('landed')}
                                    icon={BookOpen}
                                    tone="bg-warn-bg text-warn-text"
                                    title={t('location.landed')}
                                    text={t('transfer.landedText')}
                                />
                            )}
                            <ChoiceCard
                                name={radios}
                                value="repo"
                                checked={kind === 'repo'}
                                onChoose={() => setKind('repo')}
                                icon={GitBranch}
                                tone="bg-info-bg text-info-text"
                                title={t('transfer.repo')}
                                text={t('transfer.repoText')}
                                {...(repoChoices.length === 0
                                    ? { soonLabel: t('transfer.noneToPick') }
                                    : {})}
                            />
                            <ChoiceCard
                                name={radios}
                                value="global"
                                checked={kind === 'global'}
                                onChoose={() => setKind('global')}
                                icon={Laptop}
                                tone="bg-mod-bg text-mod-text"
                                title={t('transfer.global')}
                                text={t('transfer.globalText')}
                                {...(workerChoices.length === 0
                                    ? { soonLabel: t('transfer.noneToPick') }
                                    : {})}
                            />
                        </div>
                        {kind === 'repo' && repoChoices.length > 0 && (
                            <div className="flex flex-col gap-1.5">
                                <span id={repoLabel} className="text-label">
                                    {t('transfer.pickRepo')}
                                </span>
                                <Select
                                    value={chosenRepo?.id ?? ''}
                                    onValueChange={setRepositoryId}
                                >
                                    <SelectTrigger aria-labelledby={repoLabel}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {repoChoices.map((repository) => (
                                            <SelectItem key={repository.id} value={repository.id}>
                                                {repository.name || repository.key}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        {kind === 'global' && workerChoices.length > 0 && (
                            <div className="flex flex-col gap-1.5">
                                <span id={workerLabel} className="text-label">
                                    {t('transfer.pickWorker')}
                                </span>
                                <Select value={chosenWorker?.id ?? ''} onValueChange={setWorkerId}>
                                    <SelectTrigger aria-labelledby={workerLabel}>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {workerChoices.map((worker) => (
                                            <SelectItem key={worker.id} value={worker.id}>
                                                {worker.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                        <p className="text-small text-muted-foreground">{t('transfer.whole')}</p>
                    </fieldset>
                )}

                {step.kind === 'conflict' && target !== null && (
                    <div className="flex flex-col gap-4">
                        <Alert variant="warn">
                            <AlertDescription>
                                <Trans
                                    t={t}
                                    i18nKey="transfer.conflict"
                                    values={{
                                        path: itemPathAt(target, {
                                            kind: 'skill',
                                            name: io.folderFor(target, skill.folder),
                                        }),
                                    }}
                                    components={{ code: <Code /> }}
                                />
                            </AlertDescription>
                        </Alert>
                        <FileDiffList
                            compared={comparePaths([step.existing, step.files])}
                            labels={[targetLabel, sourceLabel]}
                            label={t('transfer.diffLabel')}
                        />
                        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                            <legend className="mb-1.5 font-medium">
                                {t('transfer.conflictChoice')}
                            </legend>
                            <label className="flex items-start gap-2.5">
                                <input
                                    type="radio"
                                    name={conflictName}
                                    checked={!renamed}
                                    onChange={() => setRenamed(false)}
                                    className="mt-1 size-4 accent-primary"
                                />
                                <span>{t('transfer.overwrite', { place: targetLabel })}</span>
                            </label>
                            <label className="flex items-start gap-2.5">
                                <input
                                    type="radio"
                                    name={conflictName}
                                    checked={renamed}
                                    onChange={() => setRenamed(true)}
                                    className="mt-1 size-4 accent-primary"
                                />
                                <span>
                                    <Trans
                                        t={t}
                                        i18nKey="transfer.rename"
                                        values={{
                                            folder: freeName(
                                                io.folderFor(target, skill.folder),
                                                io.takenAt(target),
                                            ),
                                        }}
                                        components={{ code: <Code /> }}
                                    />
                                </span>
                            </label>
                        </fieldset>
                    </div>
                )}

                {step.kind === 'confirm' && target !== null && (
                    <ConfirmSummary
                        mode={mode}
                        skill={skill}
                        source={source}
                        target={target}
                        folder={step.folder}
                        overwrite={step.overwrite}
                        users={users}
                        agentsChoice={agentsChoice}
                        onAgentsChoice={setAgentsChoice}
                        agentsName={agentsName}
                    />
                )}

                {working && (
                    <p role="status" className="flex items-center gap-2 text-text-2">
                        <Spinner className="size-4 text-info-text" />
                        {step.kind === 'working' ? step.line : t('transfer.reading')}
                    </p>
                )}
                {error !== null && (
                    <div ref={errorRef} tabIndex={-1} className="outline-none">
                        <Alert variant="err" role="alert">
                            <AlertDescription className="[overflow-wrap:anywhere]">
                                {error}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button
                    type="button"
                    variant="secondary"
                    onClick={close}
                    disabled={step.kind === 'working'}
                >
                    {t('transfer.cancel')}
                </Button>
                {(step.kind === 'target' || step.kind === 'reading') && (
                    <Button
                        type="button"
                        disabled={target === null}
                        loading={step.kind === 'reading'}
                        loadingLabel={t('transfer.reading')}
                        onClick={() => void next()}
                    >
                        {t('transfer.next')}
                    </Button>
                )}
                {step.kind === 'conflict' && (
                    <Button type="button" onClick={() => resolveConflict(step.files)}>
                        {t('transfer.next')}
                    </Button>
                )}
                {step.kind === 'confirm' && (
                    <Button type="button" onClick={() => void run(step.files, step.folder)}>
                        {target?.location === 'global'
                            ? t('transfer.writeOn', { worker: target.workerName })
                            : mode === 'copy'
                              ? t('transfer.copy')
                              : t('transfer.move')}
                    </Button>
                )}
                {step.kind === 'working' && (
                    <Button type="button" loading loadingLabel={step.line}>
                        {mode === 'copy' ? t('transfer.copy') : t('transfer.move')}
                    </Button>
                )}
            </DialogFooter>
        </>
    );
}

function ConfirmSummary({
    mode,
    skill,
    source,
    target,
    folder,
    overwrite,
    users,
    agentsChoice,
    onAgentsChoice,
    agentsName,
}: {
    readonly mode: TransferMode;
    readonly skill: CatalogSkill;
    readonly source: ItemPlace;
    readonly target: ItemPlace;
    readonly folder: string;
    readonly overwrite: boolean;
    readonly users: readonly Agent[];
    readonly agentsChoice: AgentsChoice;
    readonly onAgentsChoice: (choice: AgentsChoice) => void;
    readonly agentsName: string;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const item = { kind: 'skill' as const, name: folder };
    const targetPath = itemPathAt(target, item);
    const sourcePath = itemPathAt(source, { kind: 'skill', name: skill.folder });
    const canRepoint = target.location === 'repo';
    return (
        <div className="flex flex-col gap-4">
            <p className="font-medium">{t('transfer.willDo')}</p>
            <ol className="flex list-decimal flex-col gap-2 ps-5 text-small">
                <li>
                    {target.location === 'landed' && (
                        <Trans
                            t={t}
                            i18nKey={overwrite ? 'transfer.doLandedOverwrite' : 'transfer.doLanded'}
                            values={{ folder }}
                            components={{ code: <Code /> }}
                        />
                    )}
                    {target.location === 'repo' && (
                        <Trans
                            t={t}
                            i18nKey="transfer.doRepo"
                            values={{ path: targetPath, branch: changeBranchOf(item) }}
                            components={{ code: <Code /> }}
                        />
                    )}
                    {target.location === 'global' && (
                        <Trans
                            t={t}
                            i18nKey="transfer.doGlobal"
                            values={{ path: targetPath, worker: target.workerName }}
                            components={{ code: <Code />, b: <strong /> }}
                        />
                    )}
                </li>
                {mode === 'move' &&
                    (skill.location === 'landed' && users.length > 0 && agentsChoice === 'keep' ? (
                        <li>{t('transfer.doKeep', { count: users.length })}</li>
                    ) : (
                        <li>
                            {source.location === 'landed' && t('transfer.doDeleteLanded')}
                            {source.location === 'repo' && (
                                <Trans
                                    t={t}
                                    i18nKey="transfer.doRemoveRepo"
                                    values={{
                                        path: sourcePath,
                                        branch: changeBranchOf({
                                            kind: 'skill',
                                            name: skill.folder,
                                        }),
                                    }}
                                    components={{ code: <Code /> }}
                                />
                            )}
                            {source.location === 'global' && (
                                <Trans
                                    t={t}
                                    i18nKey="transfer.doRemoveGlobal"
                                    values={{ path: sourcePath, worker: source.workerName }}
                                    components={{ code: <Code />, b: <strong /> }}
                                />
                            )}
                        </li>
                    ))}
            </ol>
            {target.location === 'global' && (
                <Alert variant="warn">
                    <AlertDescription>{t('transfer.globalWarning')}</AlertDescription>
                </Alert>
            )}
            {mode === 'move' && skill.location === 'landed' && users.length > 0 && (
                <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                    <legend className="mb-1.5 font-medium">
                        {t('transfer.usedBy', {
                            count: users.length,
                            agents: users.map(({ name }) => name).join(', '),
                        })}
                    </legend>
                    <label className="flex items-start gap-2.5">
                        <input
                            type="radio"
                            name={agentsName}
                            checked={agentsChoice === 'keep'}
                            onChange={() => onAgentsChoice('keep')}
                            className="mt-1 size-4 accent-primary"
                        />
                        <span>{t('transfer.keepLanded')}</span>
                    </label>
                    <label className="flex items-start gap-2.5">
                        <input
                            type="radio"
                            name={agentsName}
                            checked={agentsChoice === 'repoint'}
                            disabled={!canRepoint}
                            onChange={() => onAgentsChoice('repoint')}
                            className="mt-1 size-4 accent-primary disabled:opacity-50"
                        />
                        <span className={canRepoint ? '' : 'text-muted-foreground'}>
                            {canRepoint
                                ? t('transfer.repoint', {
                                      repository: target.repositoryKey,
                                  })
                                : t('transfer.repointGlobal')}
                        </span>
                    </label>
                </fieldset>
            )}
        </div>
    );
}
