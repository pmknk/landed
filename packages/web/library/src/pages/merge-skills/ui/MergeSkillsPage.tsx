import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { Agent, ItemFile, SkillRef } from '@landed/contracts';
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
    Badge,
    Button,
    Checkbox,
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@landed/design-system';
import {
    COMMON_NAMESPACE,
    WorkspacePath,
    useApiClient,
    useDocumentTitle,
    usePageBreadcrumb,
} from '@landed/web-shell';
import { Merge } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    duplicateKey,
    skillIndexQueries,
    SkillIcon,
    SkillLocationBadge,
    type CatalogSkill,
} from '../../../entities/skill';
import {
    comparePaths,
    defaultChoice,
    itemPathAt,
    mergedFiles,
    placeKey,
    placeLabel,
    placeOfSkill,
    samePlace,
    TransferFailed,
    useAfterTransfer,
    useSkillIo,
    type ComparedPath,
    type ItemPlace,
    type PathChoice,
} from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { slugOf } from '../../../shared/lib/slug';
import { Code } from '../../../shared/ui/Code';
import { RailCard } from '../../../shared/ui/RailCard';
import { TextDiff } from '../../../shared/ui/TextDiff';

export interface MergeSkillsPageProps {
    readonly workspaceId: string;
    /** The folder name the copies share. */
    readonly folder: string;
}

/** One copy's read: its files, or why it could not be read. */
type CopyRead =
    | { readonly kind: 'reading' }
    | { readonly kind: 'read'; readonly files: readonly ItemFile[] }
    | { readonly kind: 'failed'; readonly reason: string };

const choiceValue = (choice: PathChoice): string =>
    choice.kind === 'side' ? `side:${choice.side}` : choice.kind;

const choiceOf = (value: string): PathChoice =>
    value === 'all' || value === 'skip'
        ? { kind: value }
        : { kind: 'side', side: Number(value.slice('side:'.length)) || 0 };

/**
 * `/skills/merge/$folder`: every copy of a skill folder name — in Landed, repositories and
 * machines — read live and compared path by path. For each path: which copy's file to keep,
 * every copy's (the others renamed with their place), or none. Then where the merged folder
 * goes (a Landed save, a pull request or a `~/.claude` write) and, optionally, which other
 * copies to remove, each by its own path, after a confirmation that lists them.
 */
export function MergeSkillsPage({ workspaceId, folder }: MergeSkillsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const api = useApiClient();
    const afterTransfer = useAfterTransfer();
    const io = useSkillIo(workspaceId);
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const copies: CatalogSkill[] = (io.catalog.all ?? []).filter(
        (skill) => duplicateKey(skill) === duplicateKey({ folder }),
    );
    const copyKeys = copies.map(({ key }) => key).join('|');
    const [reads, setReads] = useState<ReadonlyMap<string, CopyRead>>(new Map());
    const [choices, setChoices] = useState<ReadonlyMap<string, PathChoice>>(new Map());
    const [targetKey, setTargetKey] = useState<string>('');
    const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
    const [confirming, setConfirming] = useState(false);
    const [working, setWorking] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const targetLabelId = useId();
    const started = useRef('');
    useDocumentTitle(t('merge.title', { folder }));
    usePageBreadcrumb([
        { label: tCommon('workspaceNav.skills'), to: WorkspacePath.Skills },
        { label: t('merge.crumb', { folder }), to: `/skills/merge/${folder}` },
    ]);

    // Every copy is read once, as soon as the catalog lists them.
    useEffect(() => {
        if (!io.ready || copies.length === 0 || started.current === copyKeys) return;
        started.current = copyKeys;
        for (const copy of copies) {
            setReads((current) => new Map(current).set(copy.key, { kind: 'reading' }));
            io.read(copy).then(
                (files) =>
                    setReads((current) => new Map(current).set(copy.key, { kind: 'read', files })),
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

    const readCopies = copies.filter((copy) => reads.get(copy.key)?.kind === 'read');
    const filesOf = (copy: CatalogSkill): readonly ItemFile[] => {
        const read = reads.get(copy.key);
        return read?.kind === 'read' ? read.files : [];
    };
    const compared = comparePaths(readCopies.map(filesOf));
    const labels = readCopies.map((copy) => placeLabel(placeOfSkill(copy), t('location.landed')));
    const allRead =
        copies.length > 0 && copies.every((copy) => reads.get(copy.key)?.kind !== 'reading');

    // Places the merged folder can go: where a copy is, Landed, every repository, every machine.
    const places: ItemPlace[] = [];
    const addPlace = (place: ItemPlace) => {
        if (!places.some((one) => samePlace(one, place))) places.push(place);
    };
    copies.forEach((copy) => addPlace(placeOfSkill(copy)));
    addPlace({ location: 'landed' });
    for (const repository of repositories.data?.repositories ?? []) {
        addPlace({ location: 'repo', repositoryId: repository.id, repositoryKey: repository.key });
    }
    for (const worker of io.workers.filter(({ showGlobalSkills }) => showGlobalSkills)) {
        addPlace({ location: 'global', workerId: worker.id, workerName: worker.name });
    }
    const target = places.find((place) => placeKey(place) === targetKey) ?? places[0];
    const targetFolder =
        target === undefined
            ? folder
            : (copies.find((copy) => samePlace(placeOfSkill(copy), target))?.folder ??
              io.folderFor(target, copies[0]?.folder ?? folder));
    const others = copies.filter(
        (copy) => target === undefined || !samePlace(placeOfSkill(copy), target),
    );
    const usersOf = (copy: CatalogSkill): Agent[] =>
        copy.location === 'landed'
            ? (agents.data?.agents ?? []).filter((agent) =>
                  agent.skills.some(
                      (ref) => ref.kind === 'landed' && ref.skillId === copy.skill.id,
                  ),
              )
            : [];
    /** A Landed copy agents use is only removed when they can be pointed at the merged one. */
    const removable = (copy: CatalogSkill): boolean =>
        usersOf(copy).length === 0 || target?.location === 'repo' || target?.location === 'landed';
    const toRemove = others.filter((copy) => removing.has(copy.key) && removable(copy));
    const merged = mergedFiles(
        compared,
        choices,
        readCopies.map((copy) => slugOf(placeLabel(placeOfSkill(copy), 'landed'))),
    );
    const differing = compared.filter(({ same }) => !same).length;

    async function merge(): Promise<void> {
        if (target === undefined) return;
        setError(null);
        const onStatus = (line: string) => setWorking(line);
        try {
            setWorking(t('transfer.writing', { place: placeLabel(target, t('location.landed')) }));
            const existed = io.existingAt(target, targetFolder) !== undefined;
            const outcome = await io.write(
                target,
                targetFolder,
                merged,
                {
                    title: t(existed ? 'merge.commitUpdate' : 'transfer.commitAdd', {
                        folder: targetFolder,
                    }),
                    body: t('merge.prBody', {
                        folder: targetFolder,
                        from: copies
                            .map((copy) =>
                                itemPathAt(placeOfSkill(copy), {
                                    kind: 'skill',
                                    name: copy.folder,
                                }),
                            )
                            .join(', '),
                    }),
                },
                onStatus,
            );
            const mergedRef: SkillRef | null =
                outcome.location === 'landed'
                    ? { kind: 'landed', skillId: outcome.skill.id }
                    : target.location === 'repo'
                      ? { kind: 'repo', repositoryId: target.repositoryId, folder: targetFolder }
                      : null;
            for (const copy of toRemove) {
                const label = placeLabel(placeOfSkill(copy), t('location.landed'));
                const users = usersOf(copy);
                if (users.length > 0 && mergedRef !== null && copy.location === 'landed') {
                    setWorking(t('transfer.repointing'));
                    await io.repoint(users, { kind: 'landed', skillId: copy.skill.id }, mergedRef);
                }
                setWorking(t('transfer.removing', { place: label }));
                await io.remove(
                    copy,
                    {
                        title: t('transfer.commitRemove', { folder: copy.folder }),
                        body: t('merge.prRemoveBody', {
                            folder: copy.folder,
                            to: itemPathAt(target, { kind: 'skill', name: targetFolder }),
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
                { place: target, folder: targetFolder, outcome, removed: false },
                t('merge.done', { place: placeLabel(target, t('location.landed')) }),
            );
        } catch (caught) {
            void io.invalidate();
            setWorking(null);
            setError(
                caught instanceof TransferFailed
                    ? caught.reason === 'offline'
                        ? t('transfer.offline')
                        : caught.reason === 'invalid'
                          ? t('transfer.invalid')
                          : caught.message
                    : caught instanceof Error
                      ? caught.message
                      : t('failed'),
            );
        }
    }

    if (io.catalog.all !== undefined && copies.length < 2) {
        return (
            <div className="flex flex-col items-start gap-3">
                <h1 className="text-h1">{t('merge.heading', { folder })}</h1>
                <p className="text-muted-foreground">{t('merge.notDuplicate')}</p>
                <Button asChild variant="secondary">
                    <Link to="/skills">{t('live.backToSkills')}</Link>
                </Button>
            </div>
        );
    }

    return (
        <div className="grid gap-x-8 gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_19rem]">
            <header className="flex flex-wrap items-center gap-4 border-b border-line pb-5 min-[75rem]:col-span-2">
                <SkillIcon size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="text-caption font-semibold tracking-[0.06em] text-warn-text uppercase">
                        {t('merge.eyebrow')}
                    </span>
                    <h1 className="text-h1 tracking-[-0.015em] [overflow-wrap:anywhere]">
                        {t('merge.heading', { folder })}
                    </h1>
                    <p className="text-small text-text-2">
                        {t('merge.intro', { count: copies.length })}
                    </p>
                </div>
            </header>

            <div className="flex min-w-0 flex-col gap-4">
                <ul aria-label={t('merge.copies')} className="flex flex-wrap gap-2">
                    {copies.map((copy) => {
                        const read = reads.get(copy.key);
                        return (
                            <li
                                key={copy.key}
                                className="flex items-center gap-2 rounded-box border border-line px-2.5 py-1.5 text-small"
                            >
                                <SkillLocationBadge skill={copy} />
                                <span className="font-mono">{copy.folder}</span>
                                {read?.kind === 'reading' && (
                                    <>
                                        <Spinner className="size-3.5 text-info-text" />
                                        <span className="sr-only">{t('merge.reading')}</span>
                                    </>
                                )}
                                {read?.kind === 'read' && (
                                    <span className="text-muted-foreground">
                                        {t('skills.filesCount', { count: read.files.length })}
                                    </span>
                                )}
                                {read?.kind === 'failed' && (
                                    <span className="text-err-text">{read.reason}</span>
                                )}
                            </li>
                        );
                    })}
                </ul>
                <p role="status" className="text-small text-muted-foreground">
                    {allRead
                        ? t('merge.compared', { count: compared.length, differing })
                        : t('merge.reading')}
                </p>
                {compared.length > 0 && (
                    <Table>
                        <TableCaption hidden>{t('merge.tableCaption', { folder })}</TableCaption>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-[38%]">{t('merge.file')}</TableHead>
                                <TableHead>{t('merge.copiesHave')}</TableHead>
                                <TableHead className="w-[15rem]">{t('merge.keep')}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {compared.map((path) => (
                                <PathRow
                                    key={path.path}
                                    path={path}
                                    labels={labels}
                                    choice={choices.get(path.path) ?? defaultChoice(path.files)}
                                    onChoose={(choice) =>
                                        setChoices((current) =>
                                            new Map(current).set(path.path, choice),
                                        )
                                    }
                                />
                            ))}
                        </TableBody>
                    </Table>
                )}
            </div>

            <aside aria-label={t('merge.result')} className="flex min-w-0 flex-col gap-4">
                <RailCard title={t('merge.result')}>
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
                                            {placeName(place, t)}
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                        {target !== undefined && (
                            <p className="text-small text-muted-foreground [overflow-wrap:anywhere]">
                                <Trans
                                    t={t}
                                    i18nKey="merge.writes"
                                    values={{
                                        path: itemPathAt(target, {
                                            kind: 'skill',
                                            name: targetFolder,
                                        }),
                                        count: merged.length,
                                    }}
                                    components={{ code: <Code /> }}
                                />
                            </p>
                        )}
                    </div>
                    {others.length > 0 && (
                        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                            <legend className="mb-1.5 text-label">{t('merge.removeOthers')}</legend>
                            {others.map((copy) => {
                                const users = usersOf(copy);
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
                                        label={t(`merge.remove.${copy.location}`, {
                                            place: placeLabel(
                                                placeOfSkill(copy),
                                                t('location.landed'),
                                            ),
                                        })}
                                        description={
                                            users.length > 0
                                                ? can
                                                    ? t('merge.repointNote', {
                                                          count: users.length,
                                                      })
                                                    : t('merge.usedNote', { count: users.length })
                                                : undefined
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
                        <AlertDialogTitle>{t('merge.confirmTitle', { folder })}</AlertDialogTitle>
                        <AlertDialogDescription>{t('merge.confirmText')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    {target !== undefined && (
                        <ul className="flex list-disc flex-col gap-1.5 ps-5 text-small">
                            <li>
                                <Trans
                                    t={t}
                                    i18nKey={`merge.confirmWrite.${target.location}`}
                                    values={{
                                        path: itemPathAt(target, {
                                            kind: 'skill',
                                            name: targetFolder,
                                        }),
                                        worker:
                                            target.location === 'global' ? target.workerName : '',
                                    }}
                                    components={{ code: <Code />, b: <strong /> }}
                                />
                            </li>
                            {toRemove.map((copy) => {
                                const place = placeOfSkill(copy);
                                return (
                                    <li key={copy.key}>
                                        <Trans
                                            t={t}
                                            i18nKey={`merge.confirmRemove.${copy.location}`}
                                            values={{
                                                path: itemPathAt(place, {
                                                    kind: 'skill',
                                                    name: copy.folder,
                                                }),
                                                worker:
                                                    place.location === 'global'
                                                        ? place.workerName
                                                        : '',
                                            }}
                                            components={{ code: <Code />, b: <strong /> }}
                                        />
                                    </li>
                                );
                            })}
                        </ul>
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

/** A place as the target list names it. */
function placeName(place: ItemPlace, t: ReturnType<typeof useTranslation>['t']): string {
    if (place.location === 'repo') {
        return t('location.repo', { repository: place.repositoryKey });
    }
    if (place.location === 'global') return t('location.global', { worker: place.workerName });
    return t('location.landed');
}

function PathRow({
    path,
    labels,
    choice,
    onChoose,
}: {
    readonly path: ComparedPath;
    readonly labels: readonly string[];
    readonly choice: PathChoice;
    readonly onChoose: (choice: PathChoice) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const isSkillMd = path.path === 'SKILL.md';
    const chosenSide = choice.kind === 'side' ? choice.side : -1;
    const chosen = path.files[chosenSide];
    const variants = path.files.filter((file) => file !== undefined).length;
    const [open, setOpen] = useState(false);
    const diffId = useId();
    // The other copies' text versions of this path, each compared with the chosen one.
    const comparable =
        path.same || chosen === undefined || chosen.blob !== null
            ? []
            : path.files.flatMap((file, side) =>
                  file === undefined ||
                  side === chosenSide ||
                  file.blob !== null ||
                  file.content === chosen.content
                      ? []
                      : [{ file, side }],
              );
    return (
        <>
            <TableRow className="align-top">
                <TableCell>
                    <span className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                        {path.path}
                    </span>
                    {comparable.length > 0 && (
                        <button
                            type="button"
                            aria-expanded={open}
                            aria-controls={diffId}
                            onClick={() => setOpen((current) => !current)}
                            className="mt-1 block cursor-pointer text-small text-link underline-offset-3 hover:underline focus-visible:rounded-[4px] focus-visible:shadow-focus focus-visible:outline-none"
                        >
                            {open ? t('merge.hideCompare') : t('merge.compare')}
                        </button>
                    )}
                </TableCell>
                <TableCell label={t('merge.copiesHave')}>
                    {path.same ? (
                        <Badge>{t('transfer.same')}</Badge>
                    ) : (
                        <span className="flex flex-wrap gap-1">
                            {path.files.map((file, side) => (
                                <Badge key={side} variant={file === undefined ? 'neutral' : 'warn'}>
                                    {file === undefined
                                        ? t('merge.missing', { place: labels[side] ?? '' })
                                        : (labels[side] ?? '')}
                                </Badge>
                            ))}
                        </span>
                    )}
                </TableCell>
                <TableCell label={t('merge.keep')}>
                    {path.same ? (
                        <span className="text-small text-muted-foreground">
                            {t('merge.keptAsIs')}
                        </span>
                    ) : (
                        <Select
                            value={choiceValue(choice)}
                            onValueChange={(value) => onChoose(choiceOf(value))}
                        >
                            <SelectTrigger aria-label={t('merge.keepFor', { path: path.path })}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {path.files.map((file, side) =>
                                    file === undefined ? null : (
                                        <SelectItem key={side} value={`side:${side}`}>
                                            {t('merge.fromCopy', { place: labels[side] ?? '' })}
                                        </SelectItem>
                                    ),
                                )}
                                {!isSkillMd && variants > 1 && (
                                    <SelectItem value="all">{t('merge.keepAll')}</SelectItem>
                                )}
                                {!isSkillMd && (
                                    <SelectItem value="skip">{t('merge.skip')}</SelectItem>
                                )}
                            </SelectContent>
                        </Select>
                    )}
                </TableCell>
            </TableRow>
            {open && chosen !== undefined && comparable.length > 0 && (
                <TableRow>
                    <TableCell colSpan={3} id={diffId} className="bg-surface">
                        <div className="flex flex-col gap-3">
                            {comparable.map(({ file, side }) => (
                                <div key={side} className="flex flex-col gap-1">
                                    <p className="text-caption text-muted-foreground">
                                        {t('merge.versus', {
                                            from: labels[side] ?? '',
                                            to: labels[chosenSide] ?? '',
                                        })}
                                    </p>
                                    <TextDiff before={file.content} after={chosen.content} />
                                </div>
                            ))}
                        </div>
                    </TableCell>
                </TableRow>
            )}
        </>
    );
}
