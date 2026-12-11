import { Link } from '@tanstack/react-router';
import { globalPathOf, type ItemKey } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    Checkbox,
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
} from '@landed/design-system';
import { COMMON_NAMESPACE, useDocumentTitle, usePageBreadcrumb } from '@landed/web-shell';
import { Merge } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { AgentIcon } from '../../../entities/agent';
import { InstructionIcon } from '../../../entities/instruction';
import type { FileItemKind } from '../../../entities/skill';
import {
    TransferFailed,
    duplicateNameOf,
    fileNameAt,
    itemPathAt,
    placeKey,
    placeLabel,
    samePlace,
    useAfterFileTransfer,
    useFileIo,
    useLandedFiles,
    type FileCopy,
    type ItemPlace,
} from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { Code } from '../../../shared/ui/Code';
import { LocationBadge } from '../../../shared/ui/LocationBadge';
import { RailCard } from '../../../shared/ui/RailCard';
import { TextDiff } from '../../../shared/ui/TextDiff';

export interface MergeFileItemsPageProps {
    readonly workspaceId: string;
    readonly kind: FileItemKind;
    /** The name the copies share, lowercased. */
    readonly name: string;
}

type CopyRead =
    | { readonly kind: 'reading' }
    | { readonly kind: 'read'; readonly text: string }
    | { readonly kind: 'failed'; readonly reason: string };

/** The list page, by kind. */
const LIST_PATH = { agent: '/agents', instruction: '/instructions' } as const;

/**
 * `/agents/merge/$name` (and `/instructions/merge/$name`): every copy of an agent or
 * instruction file name — in Landed, repositories and machines — read live. Pick the copy
 * whose text the merged file keeps, each other copy shown as a diff against it; then where the
 * merged file goes (a Landed save, a pull request or a `~/.claude` write) and, optionally,
 * which other copies to remove, each by its own path, after a confirmation that lists them.
 * Landed copies stay: pipelines and agents refer to them.
 */
export function MergeFileItemsPage({ workspaceId, kind, name }: MergeFileItemsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const afterTransfer = useAfterFileTransfer();
    const io = useFileIo(workspaceId, kind, useLandedFiles(workspaceId, kind));
    const copies: FileCopy[] = (io.copies ?? []).filter(
        (copy) => duplicateNameOf(kind, copy.item.name) === duplicateNameOf(kind, name),
    );
    const copyKeys = copies.map(({ key }) => key).join('|');
    const [reads, setReads] = useState<ReadonlyMap<string, CopyRead>>(new Map());
    const [keptKey, setKeptKey] = useState('');
    const [targetKey, setTargetKey] = useState('');
    const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
    const [confirming, setConfirming] = useState(false);
    const [working, setWorking] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const targetLabelId = useId();
    const keptLegendId = useId();
    const started = useRef('');
    const kindLabel = t(`fileKind.${kind}`);
    const listPath = LIST_PATH[kind];
    useDocumentTitle(t('mergeFile.title', { name }));
    usePageBreadcrumb([
        {
            label: tCommon(kind === 'agent' ? 'workspaceNav.agents' : 'workspaceNav.instructions'),
            to: listPath,
        },
        { label: t('merge.crumb', { folder: name }), to: `${listPath}/merge/${name}` },
    ]);

    useEffect(() => {
        if (!io.ready || copies.length === 0 || started.current === copyKeys) return;
        started.current = copyKeys;
        for (const copy of copies) {
            setReads((current) => new Map(current).set(copy.key, { kind: 'reading' }));
            io.read(copy).then(
                (text) =>
                    setReads((current) => new Map(current).set(copy.key, { kind: 'read', text })),
                (caught: unknown) =>
                    setReads((current) =>
                        new Map(current).set(copy.key, {
                            kind: 'failed',
                            reason:
                                caught instanceof TransferFailed && caught.reason === 'offline'
                                    ? t('transfer.offline')
                                    : caught instanceof Error
                                      ? caught.message
                                      : t('failed'),
                        }),
                    ),
            );
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per set of copies
    }, [copyKeys, io.ready]);

    const textOf = (copy: FileCopy): string | undefined => {
        const read = reads.get(copy.key);
        return read?.kind === 'read' ? read.text : undefined;
    };
    const readCopies = copies.filter((copy) => textOf(copy) !== undefined);
    const allRead =
        copies.length > 0 && copies.every((copy) => reads.get(copy.key)?.kind !== 'reading');
    const kept = readCopies.find((copy) => copy.key === keptKey) ?? readCopies[0];
    const keptText = kept === undefined ? '' : (textOf(kept) ?? '');
    const label = (place: ItemPlace): string => placeLabel(place, t('location.landed'));

    // Places the merged file can go: where a copy is, Landed, every repository, every machine.
    const places: ItemPlace[] = [];
    const addPlace = (place: ItemPlace) => {
        if (!places.some((one) => samePlace(one, place))) places.push(place);
    };
    copies.forEach((copy) => addPlace(copy.place));
    addPlace({ location: 'landed' });
    for (const repository of io.repositories) {
        addPlace({ location: 'repo', repositoryId: repository.id, repositoryKey: repository.key });
    }
    const sample = copies[0]?.item ?? ({ kind, name } as ItemKey);
    if (globalPathOf(sample) !== null) {
        for (const worker of io.workers.filter(({ showGlobalSkills }) => showGlobalSkills)) {
            addPlace({ location: 'global', workerId: worker.id, workerName: worker.name });
        }
    }
    const target = places.find((place) => placeKey(place) === targetKey) ?? places[0];
    const targetItem: ItemKey =
        (target && copies.find((copy) => samePlace(copy.place, target))?.item) ??
        ({
            kind,
            name: target === undefined ? sample.name : fileNameAt(kind, target, sample.name),
        } as ItemKey);
    const others = copies.filter((copy) => target === undefined || !samePlace(copy.place, target));
    const removable = (copy: FileCopy): boolean => copy.location !== 'landed';
    const toRemove = others.filter((copy) => removing.has(copy.key) && removable(copy));

    async function merge(): Promise<void> {
        if (target === undefined || kept === undefined) return;
        setError(null);
        const onStatus = (line: string) => setWorking(line);
        try {
            setWorking(t('transfer.writing', { place: label(target) }));
            const existed = io.existingAt(target, targetItem.name) !== undefined;
            const outcome = await io.write(
                target,
                targetItem,
                keptText,
                {
                    title: t(existed ? 'mergeFile.commitUpdate' : 'transferFile.commitAdd', {
                        kind: kindLabel,
                        name: targetItem.name,
                    }),
                    body: t('mergeFile.prBody', {
                        kind: kindLabel,
                        name: targetItem.name,
                        from: copies.map((copy) => itemPathAt(copy.place, copy.item)).join(', '),
                    }),
                },
                onStatus,
            );
            for (const copy of toRemove) {
                setWorking(t('transfer.removing', { place: label(copy.place) }));
                await io.remove(
                    copy,
                    {
                        title: t('transferFile.commitRemove', {
                            kind: kindLabel,
                            name: copy.item.name,
                        }),
                        body: t('mergeFile.prRemoveBody', {
                            kind: kindLabel,
                            name: copy.item.name,
                            to: itemPathAt(target, targetItem),
                        }),
                    },
                    onStatus,
                );
            }
            await io.invalidate();
            setConfirming(false);
            setWorking(null);
            afterTransfer(
                'copy',
                { place: target, item: targetItem, outcome, removed: false },
                t('merge.done', { place: label(target) }),
            );
        } catch (caught) {
            void io.invalidate();
            setWorking(null);
            setError(
                caught instanceof TransferFailed
                    ? caught.reason === 'offline'
                        ? t('transfer.offline')
                        : caught.reason === 'invalid'
                          ? t('transfer.invalidFile')
                          : caught.message
                    : caught instanceof Error
                      ? caught.message
                      : t('failed'),
            );
        }
    }

    if (io.copies !== undefined && copies.length < 2) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{t('merge.heading', { folder: name })}</h1>
                <p className="text-muted-foreground">{t('mergeFile.notDuplicate')}</p>
                <Button asChild variant="secondary">
                    <Link to={listPath}>{t('liveFile.back')}</Link>
                </Button>
            </div>
        );
    }

    const unmapped =
        target?.location === 'landed' ? io.landed.unmappedOf(targetItem.name, keptText) : [];

    return (
        <div className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]">
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                {kind === 'agent' ? (
                    <AgentIcon template={null} size="lg" />
                ) : (
                    <InstructionIcon size="lg" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {t('merge.eyebrow')}
                    </span>
                    <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                        {t('merge.heading', { folder: name })}
                    </h1>
                    <p className="text-small text-text-2">
                        {t('mergeFile.intro', { count: copies.length, kind: kindLabel })}
                    </p>
                </div>
            </header>

            <div className="flex min-w-0 flex-col gap-4">
                <p role="status" className="text-small text-muted-foreground">
                    {allRead
                        ? t('mergeFile.read', { count: readCopies.length })
                        : t('merge.reading')}
                </p>
                <fieldset
                    aria-labelledby={keptLegendId}
                    className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
                >
                    <legend id={keptLegendId} className="mb-1 text-label">
                        {t('mergeFile.keep')}
                    </legend>
                    {copies.map((copy) => {
                        const read = reads.get(copy.key);
                        const text = textOf(copy);
                        const isKept = kept?.key === copy.key;
                        return (
                            <div
                                key={copy.key}
                                className={`flex flex-col gap-2 rounded-box border p-3 ${isKept ? 'border-info-text/40 bg-info-bg/30' : 'border-line'}`}
                            >
                                <label className="flex cursor-pointer flex-wrap items-center gap-2">
                                    <input
                                        type="radio"
                                        name={`${keptLegendId}-kept`}
                                        className="size-4 accent-[var(--color-info-text)]"
                                        checked={isKept}
                                        disabled={text === undefined}
                                        onChange={() => setKeptKey(copy.key)}
                                    />
                                    <LocationBadge
                                        location={copy.location}
                                        placeName={
                                            copy.location === 'landed' ? '' : copy.row.placeName
                                        }
                                    />
                                    <span className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                                        {itemPathAt(copy.place, copy.item)}
                                    </span>
                                    {read?.kind === 'reading' && (
                                        <>
                                            <Spinner className="size-3.5 text-info-text" />
                                            <span className="sr-only">{t('merge.reading')}</span>
                                        </>
                                    )}
                                    {isKept && (
                                        <span className="text-small font-semibold text-info-text">
                                            {t('mergeFile.kept')}
                                        </span>
                                    )}
                                </label>
                                {read?.kind === 'failed' && (
                                    <p className="text-small text-err-text">{read.reason}</p>
                                )}
                                {text !== undefined &&
                                    !isKept &&
                                    kept !== undefined &&
                                    (text === keptText ? (
                                        <p className="text-small text-muted-foreground">
                                            {t('mergeFile.sameAsKept')}
                                        </p>
                                    ) : (
                                        <details className="group">
                                            <summary className="cursor-pointer text-small text-link underline-offset-3 hover:underline">
                                                {t('merge.versus', {
                                                    from: label(copy.place),
                                                    to: label(kept.place),
                                                })}
                                            </summary>
                                            <div className="mt-2">
                                                <TextDiff before={text} after={keptText} />
                                            </div>
                                        </details>
                                    ))}
                            </div>
                        );
                    })}
                </fieldset>
            </div>

            <aside aria-label={t('mergeFile.result')} className="flex min-w-0 flex-col gap-4">
                <RailCard title={t('mergeFile.result')}>
                    <div className="flex flex-col gap-1.5">
                        <span id={targetLabelId} className="text-label">
                            {t('merge.target')}
                        </span>
                        <Select
                            value={target === undefined ? '' : placeKey(target)}
                            onValueChange={setTargetKey}
                        >
                            <SelectTrigger aria-labelledby={targetLabelId}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    {places.map((place) => (
                                        <SelectItem key={placeKey(place)} value={placeKey(place)}>
                                            {place.location === 'repo'
                                                ? t('location.repo', {
                                                      repository: place.repositoryKey,
                                                  })
                                                : place.location === 'global'
                                                  ? t('location.global', {
                                                        worker: place.workerName,
                                                    })
                                                  : t('location.landed')}
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                        {target !== undefined && (
                            <p className="text-small text-muted-foreground [overflow-wrap:anywhere]">
                                <Trans
                                    t={t}
                                    i18nKey="mergeFile.writes"
                                    values={{ path: itemPathAt(target, targetItem) }}
                                    components={{ code: <Code /> }}
                                />
                            </p>
                        )}
                    </div>
                    {others.length > 0 && (
                        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                            <legend className="mb-1.5 text-label">{t('merge.removeOthers')}</legend>
                            {others.map((copy) => {
                                const can = removable(copy);
                                return (
                                    <Checkbox
                                        key={copy.key}
                                        checked={can && removing.has(copy.key)}
                                        disabled={!can}
                                        onChange={(event) =>
                                            setRemoving((current) => {
                                                const next = new Set(current);
                                                if (event.target.checked) next.add(copy.key);
                                                else next.delete(copy.key);
                                                return next;
                                            })
                                        }
                                        label={t(`mergeFile.remove.${copy.location}`, {
                                            kind: kindLabel,
                                            place: label(copy.place),
                                        })}
                                        description={
                                            can
                                                ? undefined
                                                : t('mergeFile.landedStays', { kind: kindLabel })
                                        }
                                    />
                                );
                            })}
                        </fieldset>
                    )}
                    <Button
                        type="button"
                        disabled={!allRead || readCopies.length < 2 || target === undefined}
                        aria-haspopup="dialog"
                        onClick={() => {
                            setError(null);
                            setConfirming(true);
                        }}
                    >
                        <Merge aria-hidden="true" className="size-3.5!" />
                        {t('merge.merge')}
                    </Button>
                    {readCopies.length < copies.length && allRead && (
                        <p className="text-small text-warn-text">{t('merge.someUnread')}</p>
                    )}
                </RailCard>
            </aside>

            <AlertDialog
                open={confirming}
                onOpenChange={(next) => {
                    if (working === null) setConfirming(next);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('merge.confirmTitle', { folder: name })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('merge.confirmText')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    {target !== undefined && kept !== undefined && (
                        <ul className="flex list-disc flex-col gap-1.5 ps-5 text-small">
                            <li>
                                <Trans
                                    t={t}
                                    i18nKey={`mergeFile.confirmWrite.${target.location}`}
                                    values={{
                                        path: itemPathAt(target, targetItem),
                                        from: label(kept.place),
                                        worker:
                                            target.location === 'global' ? target.workerName : '',
                                    }}
                                    components={{ code: <Code />, b: <strong /> }}
                                />
                            </li>
                            {toRemove.map((copy) => (
                                <li key={copy.key}>
                                    <Trans
                                        t={t}
                                        i18nKey={`merge.confirmRemove.${copy.location}`}
                                        values={{
                                            path: itemPathAt(copy.place, copy.item),
                                            worker:
                                                copy.place.location === 'global'
                                                    ? copy.place.workerName
                                                    : '',
                                        }}
                                        components={{ code: <Code />, b: <strong /> }}
                                    />
                                </li>
                            ))}
                        </ul>
                    )}
                    {unmapped.length > 0 && (
                        <Alert variant="warn">
                            <AlertDescription>
                                <span className="flex flex-col gap-1">
                                    <span>{t('transferFile.notMapped')}</span>
                                    <span className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                                        {unmapped.join(', ')}
                                    </span>
                                </span>
                            </AlertDescription>
                        </Alert>
                    )}
                    {target?.location === 'global' && (
                        <p className="text-small text-warn-text">{t('transfer.globalWarning')}</p>
                    )}
                    {working !== null && (
                        <p role="status" className="flex items-center gap-2 text-small text-text-2">
                            <Spinner className="size-4 text-info-text" />
                            {working}
                        </p>
                    )}
                    {error !== null && (
                        <Alert variant="err" role="alert">
                            <AlertDescription className="[overflow-wrap:anywhere]">
                                {error}
                            </AlertDescription>
                        </Alert>
                    )}
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={working !== null}>
                            {t('cancel')}
                        </AlertDialogCancel>
                        <AlertDialogAction
                            loading={working !== null}
                            onClick={(event) => {
                                event.preventDefault();
                                void merge();
                            }}
                        >
                            {target?.location === 'global'
                                ? t('transfer.writeOn', { worker: target.workerName })
                                : t('merge.merge')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
