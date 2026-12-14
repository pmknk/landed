import { changeBranchOf, globalPathOf, type ItemKey } from '@landed/contracts';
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
import { BookOpen, GitBranch, Laptop } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { freeName } from '../../../shared/lib/slug';
import { ChoiceCard } from '../../../shared/ui/ChoiceCard';
import { Code } from '../../../shared/ui/Code';
import { TextDiff } from '../../../shared/ui/TextDiff';
import type { FileCopy, FileIo, FileWriteOutcome } from '../api/file-io';
import { TransferFailed } from '../api/skill-io';
import { fileNameAt, itemPathAt, placeLabel, samePlace, type ItemPlace } from '../model/item-place';
import type { TransferMode } from './TransferSkillDialog';

/** Where a file transfer wrote the item. */
export interface FileTransferDone {
    readonly place: ItemPlace;
    readonly item: ItemKey;
    readonly outcome: FileWriteOutcome;
    readonly removed: boolean;
}

export interface TransferFileDialogProps {
    readonly workspaceId: string;
    readonly io: FileIo;
    readonly copy: FileCopy;
    readonly mode: TransferMode;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** "Copy into Landed": Landed is the only target, so no place is offered. */
    readonly toLanded?: boolean;
    readonly onDone: (done: FileTransferDone) => void;
    /** The name the file takes at a place (Landed agents are slugs; a rule is `CLAUDE.md` on a machine). */
    readonly nameFor?: (place: ItemPlace, name: string) => string;
}

type TargetKind = 'landed' | 'repo' | 'global';

type Step =
    | { readonly kind: 'target' }
    | { readonly kind: 'reading' }
    | { readonly kind: 'conflict'; readonly text: string; readonly existing: string }
    | {
          readonly kind: 'confirm';
          readonly text: string;
          readonly item: ItemKey;
          readonly overwrite: boolean;
      }
    | { readonly kind: 'working'; readonly line: string };

/**
 * "Copy to…" and "Move to…" for an agent or an instruction file: Landed, a repository (a pull
 * request) or a machine's `~/.claude` (named, confirmed, written atomically). A file of that
 * name at the target is compared line by line first — overwrite it, keep both under
 * `<name>-2`, or cancel. Saving to Landed says what of the file did not map.
 */
export function TransferFileDialog({ open, onOpenChange, ...props }: TransferFileDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[44rem] gap-0 p-0">
                {open && <TransferFileBody {...props} close={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function TransferFileBody({
    io,
    copy,
    mode,
    onDone,
    nameFor = (place, name) => fileNameAt(io.kind, place, name),
    toLanded = false,
    close,
}: Omit<TransferFileDialogProps, 'open' | 'onOpenChange'> & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const source = copy.place;
    const kindLabel = t(`fileKind.${io.kind}`);
    const repoChoices = io.repositories.filter(
        (repository) => !(source.location === 'repo' && source.repositoryId === repository.id),
    );
    const globalItem = {
        ...copy.item,
        name: nameFor({ location: 'global', workerId: '', workerName: '' }, copy.item.name),
    } as ItemKey;
    const workerChoices =
        globalPathOf(globalItem) !== null
            ? io.workers.filter(
                  (worker) =>
                      worker.showGlobalSkills &&
                      !(source.location === 'global' && source.workerId === worker.id),
              )
            : [];
    const [kind, setKind] = useState<TargetKind>(source.location === 'landed' ? 'repo' : 'landed');
    const [repositoryId, setRepositoryId] = useState('');
    const [workerId, setWorkerId] = useState('');
    const [step, setStep] = useState<Step>({ kind: 'target' });
    const [renamed, setRenamed] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const errorRef = useRef<HTMLDivElement>(null);
    const radios = useId();
    const repoLabel = useId();
    const workerLabel = useId();
    const conflictName = useId();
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
                  ? { location: 'repo', repositoryId: chosenRepo.id, repositoryKey: chosenRepo.key }
                  : null
              : chosenWorker
                ? { location: 'global', workerId: chosenWorker.id, workerName: chosenWorker.name }
                : null;
    const landedLabel = t('location.landed');
    const sourceLabel = placeLabel(source, landedLabel);
    const targetLabel = target === null ? '' : placeLabel(target, landedLabel);
    const targetItem = (name: string): ItemKey =>
        ({ ...copy.item, name: target === null ? name : nameFor(target, name) }) as ItemKey;

    const failure = (caught: unknown): string =>
        caught instanceof TransferFailed
            ? caught.reason === 'offline'
                ? t('transfer.offline')
                : caught.reason === 'invalid'
                  ? t('transfer.invalidFile', { kind: kindLabel })
                  : caught.message
            : caught instanceof Error
              ? caught.message
              : t('failed');

    async function next(): Promise<void> {
        if (target === null || samePlace(target, source)) return;
        setError(null);
        setStep({ kind: 'reading' });
        try {
            const text = await io.read(copy);
            const item = targetItem(copy.item.name);
            const existing = io.existingAt(target, item.name);
            if (existing === undefined) {
                setStep({ kind: 'confirm', text, item, overwrite: false });
                return;
            }
            setStep({ kind: 'conflict', text, existing: await io.read(existing) });
        } catch (caught) {
            setStep({ kind: 'target' });
            setError(failure(caught));
        }
    }

    const renamedItem = (): ItemKey => {
        const item = targetItem(copy.item.name);
        return target === null
            ? item
            : ({ ...item, name: freeName(item.name, io.takenAt(target)) } as ItemKey);
    };
    const canRename = targetItem(copy.item.name).name !== 'CLAUDE.md';

    async function run(text: string, item: ItemKey): Promise<void> {
        if (target === null) return;
        setError(null);
        const onStatus = (line: string) => setStep({ kind: 'working', line });
        setStep({ kind: 'working', line: t('transfer.writing', { place: targetLabel }) });
        let outcome: FileWriteOutcome;
        try {
            const existed = io.existingAt(target, item.name) !== undefined;
            outcome = await io.write(
                target,
                item,
                text,
                {
                    title: t(existed ? 'transferFile.commitUpdate' : 'transferFile.commitAdd', {
                        kind: kindLabel,
                        name: item.name,
                    }),
                    body: t('transferFile.prBody', {
                        kind: kindLabel,
                        name: item.name,
                        from: itemPathAt(source, copy.item),
                    }),
                },
                onStatus,
            );
        } catch (caught) {
            void io.invalidate();
            setStep({ kind: 'confirm', text, item, overwrite: false });
            setError(failure(caught));
            return;
        }
        let removed = false;
        if (mode === 'move') {
            try {
                setStep({ kind: 'working', line: t('transfer.removing', { place: sourceLabel }) });
                await io.remove(
                    copy,
                    {
                        title: t('transferFile.commitRemove', {
                            kind: kindLabel,
                            name: copy.item.name,
                        }),
                        body: t('transferFile.prRemoveBody', {
                            kind: kindLabel,
                            name: copy.item.name,
                            to: itemPathAt(target, item),
                        }),
                    },
                    onStatus,
                );
                removed = true;
            } catch (caught) {
                void io.invalidate();
                setStep({ kind: 'target' });
                setError(t('transfer.removeFailed', { reason: failure(caught) }));
                return;
            }
        }
        await io.invalidate();
        onDone({ place: target, item, outcome, removed });
        close();
    }

    const name = copy.location === 'landed' ? copy.landed.label : copy.item.name;
    const working = step.kind === 'working' || step.kind === 'reading';

    return (
        <>
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">
                    {toLanded
                        ? t('groups.copyInto.title', { name })
                        : t(mode === 'copy' ? 'transfer.copyTitle' : 'transfer.moveTitle', {
                              name,
                          })}
                </DialogTitle>
                <DialogDescription>
                    <Trans
                        t={t}
                        i18nKey={
                            toLanded
                                ? 'groups.copyInto.text'
                                : mode === 'copy'
                                  ? 'transferFile.copyText'
                                  : 'transferFile.moveText'
                        }
                        values={{ path: itemPathAt(source, copy.item) }}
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
                                    text={t(`transferFile.landedText.${io.kind}`)}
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
                                text={t(`transferFile.repoText.${io.kind}`)}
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
                                text={t(`transferFile.globalText.${io.kind}`)}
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
                    </fieldset>
                )}

                {step.kind === 'conflict' && target !== null && (
                    <div className="flex flex-col gap-4">
                        <Alert variant="warn">
                            <AlertDescription>
                                <Trans
                                    t={t}
                                    i18nKey="transferFile.conflict"
                                    values={{
                                        path: itemPathAt(target, targetItem(copy.item.name)),
                                        from: targetLabel,
                                        to: sourceLabel,
                                    }}
                                    components={{ code: <Code /> }}
                                />
                            </AlertDescription>
                        </Alert>
                        <p className="text-caption text-muted-foreground">
                            {t('merge.versus', { from: targetLabel, to: sourceLabel })}
                        </p>
                        {step.existing === step.text ? (
                            <p className="text-small text-text-2">{t('transferFile.same')}</p>
                        ) : (
                            <TextDiff before={step.existing} after={step.text} />
                        )}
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
                            {canRename && (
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
                                            values={{ folder: renamedItem().name }}
                                            components={{ code: <Code /> }}
                                        />
                                    </span>
                                </label>
                            )}
                        </fieldset>
                    </div>
                )}

                {step.kind === 'confirm' && target !== null && (
                    <div className="flex flex-col gap-4">
                        <p className="font-medium">{t('transfer.willDo')}</p>
                        <ol className="flex list-decimal flex-col gap-2 ps-5 text-small">
                            <li>
                                {target.location === 'landed' && (
                                    <Trans
                                        t={t}
                                        i18nKey={
                                            step.overwrite
                                                ? 'transferFile.doLandedOverwrite'
                                                : 'transferFile.doLanded'
                                        }
                                        values={{ kind: kindLabel, name: step.item.name }}
                                        components={{ code: <Code /> }}
                                    />
                                )}
                                {target.location === 'repo' && (
                                    <Trans
                                        t={t}
                                        i18nKey="transfer.doRepo"
                                        values={{
                                            path: itemPathAt(target, step.item),
                                            branch: changeBranchOf(step.item),
                                        }}
                                        components={{ code: <Code /> }}
                                    />
                                )}
                                {target.location === 'global' && (
                                    <Trans
                                        t={t}
                                        i18nKey="transfer.doGlobal"
                                        values={{
                                            path: itemPathAt(target, step.item),
                                            worker: target.workerName,
                                        }}
                                        components={{ code: <Code />, b: <strong /> }}
                                    />
                                )}
                            </li>
                            {mode === 'move' && (
                                <li>
                                    {source.location === 'repo' && (
                                        <Trans
                                            t={t}
                                            i18nKey="transfer.doRemoveRepo"
                                            values={{
                                                path: itemPathAt(source, copy.item),
                                                branch: changeBranchOf(copy.item),
                                            }}
                                            components={{ code: <Code /> }}
                                        />
                                    )}
                                    {source.location === 'global' && (
                                        <Trans
                                            t={t}
                                            i18nKey="transfer.doRemoveGlobal"
                                            values={{
                                                path: itemPathAt(source, copy.item),
                                                worker: source.workerName,
                                            }}
                                            components={{ code: <Code />, b: <strong /> }}
                                        />
                                    )}
                                </li>
                            )}
                        </ol>
                        {target.location === 'landed' && (
                            <Unmapped names={io.landed.unmappedOf(step.item.name, step.text)} />
                        )}
                        {target.location === 'global' && (
                            <Alert variant="warn">
                                <AlertDescription>{t('transfer.globalWarning')}</AlertDescription>
                            </Alert>
                        )}
                    </div>
                )}

                {working && (
                    <p role="status" className="flex items-center gap-2 text-text-2">
                        <Spinner className="size-4 text-info-text" />
                        {step.kind === 'working' ? step.line : t('transferFile.reading')}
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
                        loadingLabel={t('transferFile.reading')}
                        onClick={() => void next()}
                    >
                        {t('transfer.next')}
                    </Button>
                )}
                {step.kind === 'conflict' && (
                    <Button
                        type="button"
                        onClick={() =>
                            setStep({
                                kind: 'confirm',
                                text: step.text,
                                item:
                                    renamed && canRename
                                        ? renamedItem()
                                        : targetItem(copy.item.name),
                                overwrite: !(renamed && canRename),
                            })
                        }
                    >
                        {t('transfer.next')}
                    </Button>
                )}
                {step.kind === 'confirm' && (
                    <Button type="button" onClick={() => void run(step.text, step.item)}>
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

/** What a Landed save leaves out of the file, listed before it is saved. */
function Unmapped({ names }: { readonly names: readonly string[] }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (names.length === 0) {
        return <p className="text-small text-text-2">{t('transferFile.allMapped')}</p>;
    }
    return (
        <Alert variant="warn">
            <AlertDescription>
                <span className="flex flex-col gap-1">
                    <span>{t('transferFile.notMapped')}</span>
                    <span className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                        {names.join(', ')}
                    </span>
                </span>
            </AlertDescription>
        </Alert>
    );
}
