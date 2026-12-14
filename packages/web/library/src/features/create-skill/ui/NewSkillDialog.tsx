import { CreateSkillInput, LibraryErrorCode, SkillInvocation, type Skill } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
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
import { useQuery } from '@tanstack/react-query';
import { ApiError, useAnnounce, useApiClient } from '@landed/web-shell';
import { Check, CircleAlert, File, FolderOpen, Sparkles, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { SkillFileIcon, skillFileKind, skillIndexQueries } from '../../../entities/skill';
import { useRepoWorkerPicker, writeRepoItem } from '../../../entities/test-run';
import { itemFilesOfSkill } from '../../../shared/lib/item-files';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { freeName } from '../../../shared/lib/slug';
import {
    chosenFolderName,
    pathInFolder,
    readPickedFiles,
    sizeInKb,
    skillFileOfPicked,
} from '../../../shared/lib/skill-files';
import { ChoiceCard } from '../../../shared/ui/ChoiceCard';
import { Code } from '../../../shared/ui/Code';
import { useCreateSkill } from '../api/create-skill.mutation';
import { scriptsOf, skillFileOf, skillFromFolder, type SkillFolder } from '../model/skill-folder';

/** Where a new skill starts from; only a folder and blank are there yet. */
export const SkillStart = {
    Import: 'import',
    Draft: 'draft',
    Repository: 'repository',
    Blank: 'blank',
} as const;
export type SkillStart = (typeof SkillStart)[keyof typeof SkillStart];

const CONFLICT = 409;

export interface NewSkillDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The choice the dialog opens on: "Import folder" opens it on Import a folder. */
    readonly initialStart?: SkillStart;
    /** The workspace's folder names, so a new skill gets one of its own. */
    readonly takenFolders: ReadonlySet<string>;
    /** "From a repository": shows the Repo skills on the Skills page, to copy to Landed. */
    readonly onShowRepoSkills: () => void;
    /** Once the skill exists, e.g. to open its editor. */
    readonly onCreated: (skill: Skill) => void;
    /**
     * Once a new skill's pull request is open in a repository (saved there instead of in
     * Landed), e.g. to open it.
     */
    readonly onCreatedInRepo?: (place: { repositoryId: string; folder: string }) => void;
}

/** "Save in": Landed, or a repository by id (through a pull request). */
const LANDED_PLACE = 'landed';

/**
 * "New skill": "Import a folder" (a folder with SKILL.md, read in the browser: its files, the
 * name and "when to use it" from SKILL.md, and a warning when it has a script; binary files are
 * sent with the skill), "From a repository" (Repo skills are listed on the Skills page already:
 * it shows them, to open one and copy it to Landed) or "Start blank"; "Draft from your docs"
 * is shown as coming soon. The skill is handed on once saved, to open its editor.
 */
export function NewSkillDialog({ open, onOpenChange, ...props }: NewSkillDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[42rem] gap-0 p-0">
                {open && <NewSkillForm {...props} close={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

type Failure = 'failed' | 'folderTaken' | 'invalid';

function NewSkillForm({
    workspaceId,
    initialStart = SkillStart.Import,
    takenFolders,
    onShowRepoSkills,
    onCreated,
    onCreatedInRepo,
    close,
}: Omit<NewSkillDialogProps, 'open' | 'onOpenChange'> & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const api = useApiClient();
    const [sending, setSending] = useState(false);
    const create = useCreateSkill(workspaceId);
    const startName = useId();
    const [start, setStart] = useState<SkillStart>(initialStart);
    const [folder, setFolder] = useState<SkillFolder | null>(null);
    const [reading, setReading] = useState(false);
    const [failure, setFailure] = useState<Failure | null>(null);
    const [place, setPlace] = useState<string>(LANDED_PLACE);
    const [repoError, setRepoError] = useState<string | null>(null);
    const [status, setStatus] = useState<string | null>(null);
    const placeId = useId();
    const hintId = useId();
    const repositories = useQuery(skillIndexQueries.repositories(api, workspaceId));
    const pickWorker = useRepoWorkerPicker(workspaceId);
    const inRepo = place !== LANDED_PLACE;
    const repoWorker = inRepo ? pickWorker(place) : null;

    const imported = folder ? skillFromFolder(folder, takenFolders) : undefined;
    const ready =
        start === SkillStart.Blank ||
        (start === SkillStart.Import && !!imported) ||
        start === SkillStart.Repository;

    async function submit(): Promise<void> {
        if (create.isPending || sending || !ready) return;
        setFailure(null);
        if (start === SkillStart.Repository) {
            onShowRepoSkills();
            close();
            return;
        }
        let input: CreateSkillInput;
        if (start === SkillStart.Import && imported) {
            setSending(true);
            try {
                const files = [];
                for (const file of imported.files) {
                    files.push(await skillFileOfPicked(api, workspaceId, file));
                }
                input = { ...imported.settings, files };
            } catch {
                setFailure('failed');
                return;
            } finally {
                setSending(false);
            }
        } else {
            input = {
                name: t('newSkill.blankName'),
                folderName: freeName(t('newSkill.blankFolder'), takenFolders),
                description: t('newSkill.blankDescription'),
                invocation: SkillInvocation.enum.auto,
                body: `# ${t('newSkill.blankName')}\n\n`,
                extraFrontmatter: '',
                files: [],
            };
        }
        if (!CreateSkillInput.safeParse(input).success) {
            setFailure('invalid');
            return;
        }
        if (inRepo) {
            if (repoWorker === null) return;
            setSending(true);
            setRepoError(null);
            try {
                const result = await writeRepoItem(
                    api,
                    workspaceId,
                    { repositoryId: place, workerId: repoWorker },
                    {
                        item: { kind: 'skill', name: input.folderName },
                        files: itemFilesOfSkill(input),
                        title: t('newSkill.repoCommit', { folder: input.folderName }),
                        body: t('newSkill.repoPrBody', { folder: input.folderName }),
                        openPr: true,
                        draft: false,
                        remote: 'origin',
                        tokenSecret: 'GITHUB_TOKEN',
                    },
                    setStatus,
                );
                announce(
                    result.pr?.number != null
                        ? t('newSkill.repoCreated', { number: result.pr.number })
                        : t('repoEdit.pushed', { branch: result.branch }),
                    { snackbar: 'ok' },
                );
                close();
                onCreatedInRepo?.({ repositoryId: place, folder: input.folderName });
            } catch (error) {
                setRepoError(error instanceof Error ? error.message : t('failed'));
            } finally {
                setSending(false);
            }
            return;
        }
        try {
            const skill = await create.mutateAsync(input);
            announce(t('newSkill.created', { name: skill.name }), { snackbar: 'ok' });
            close();
            onCreated(skill);
        } catch (error) {
            const taken =
                error instanceof ApiError &&
                error.status === CONFLICT &&
                error.code === LibraryErrorCode.enum.SkillFolderTaken;
            setFailure(taken ? 'folderTaken' : 'failed');
        }
    }

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('newSkill.title')}</DialogTitle>
                <DialogDescription>{t('newSkill.description')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <fieldset className="m-0 min-w-0 border-0 p-0">
                    <legend className="mb-2.5 font-medium">{t('newSkill.startFrom')}</legend>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                        <ChoiceCard
                            name={startName}
                            value={SkillStart.Import}
                            checked={start === SkillStart.Import}
                            onChoose={() => setStart(SkillStart.Import)}
                            icon={Upload}
                            tone="bg-warn-bg text-warn-text"
                            title={t('newSkill.import')}
                            text={t('newSkill.importText')}
                        />
                        <ChoiceCard
                            name={startName}
                            value={SkillStart.Draft}
                            checked={start === SkillStart.Draft}
                            onChoose={() => setStart(SkillStart.Draft)}
                            icon={Sparkles}
                            title={t('newSkill.draft')}
                            text={t('newSkill.draftText')}
                            soonLabel={t('soon')}
                        />
                        <ChoiceCard
                            name={startName}
                            value={SkillStart.Repository}
                            checked={start === SkillStart.Repository}
                            onChoose={() => setStart(SkillStart.Repository)}
                            icon={FolderOpen}
                            tone="bg-info-bg text-info-text"
                            title={t('newSkill.repository')}
                            text={t('newSkill.repositoryText')}
                        />
                        <ChoiceCard
                            name={startName}
                            value={SkillStart.Blank}
                            checked={start === SkillStart.Blank}
                            onChoose={() => setStart(SkillStart.Blank)}
                            icon={File}
                            title={t('newSkill.blank')}
                            text={t('newSkill.blankText')}
                        />
                    </div>
                </fieldset>
                {start === SkillStart.Import && (
                    <FolderImport
                        folder={folder}
                        reading={reading}
                        onReading={setReading}
                        onFolder={(chosen) => {
                            setFolder(chosen);
                            setFailure(null);
                        }}
                    />
                )}
                {start === SkillStart.Repository && (
                    <Alert>
                        <AlertDescription>{t('newSkill.repositoryNote')}</AlertDescription>
                    </Alert>
                )}
                {(start === SkillStart.Blank || start === SkillStart.Import) && (
                    <div className="flex flex-col gap-1.5">
                        <span id={placeId} className="text-label">
                            {t('newSkill.saveIn')}
                        </span>
                        <Select value={place} onValueChange={setPlace}>
                            <SelectTrigger aria-labelledby={placeId} aria-describedby={hintId}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={LANDED_PLACE}>
                                    {t('newSkill.saveInLanded')}
                                </SelectItem>
                                {(repositories.data?.repositories ?? []).map((repository) => (
                                    <SelectItem key={repository.id} value={repository.id}>
                                        {t('newSkill.saveInRepo', {
                                            repository: repository.name || repository.key,
                                        })}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p
                            id={hintId}
                            className={
                                inRepo && repoWorker === null
                                    ? 'text-small text-err-text'
                                    : 'text-small text-muted-foreground'
                            }
                        >
                            {!inRepo
                                ? t('newSkill.saveInLandedHint')
                                : repoWorker === null
                                  ? t('repoEdit.noWorker')
                                  : t('newSkill.saveInRepoHint')}
                        </p>
                    </div>
                )}
                {sending && inRepo && (
                    <p role="status" className="flex items-center gap-2 text-text-2">
                        <Spinner className="size-4 text-info-text" />
                        <span>{status ?? t('repoEdit.saving')}</span>
                    </p>
                )}
                {repoError && (
                    <Alert variant="err" role="alert">
                        <AlertDescription className="[overflow-wrap:anywhere]">
                            {repoError}
                        </AlertDescription>
                    </Alert>
                )}
                {failure && (
                    <Alert variant="err">
                        <AlertDescription>
                            {failure === 'folderTaken'
                                ? t('newSkill.folderTaken', {
                                      folder: imported?.settings.folderName ?? '',
                                  })
                                : failure === 'invalid'
                                  ? t('newSkill.invalid')
                                  : t('failed')}
                        </AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button
                    type="submit"
                    disabled={!ready || (inRepo && repoWorker === null)}
                    loading={create.isPending || sending}
                    loadingLabel=""
                >
                    {inRepo && start !== SkillStart.Repository
                        ? t('newSkill.openPr')
                        : start === SkillStart.Import
                          ? t('newSkill.importAndEdit')
                          : start === SkillStart.Repository
                            ? t('newSkill.showRepoSkills')
                            : t('newSkill.createBlank')}
                </Button>
            </DialogFooter>
        </form>
    );
}

interface FolderImportProps {
    readonly folder: SkillFolder | null;
    readonly reading: boolean;
    readonly onReading: (reading: boolean) => void;
    readonly onFolder: (folder: SkillFolder) => void;
}

/**
 * The folder part of "Import a folder": "Choose a folder with SKILL.md" opens the browser's
 * folder picker; the chosen folder's text files are read here, never uploaded. Then the
 * folder's files with their kind and size, whether SKILL.md was found, the name and "when to
 * use it" it gives, and a warning to read its scripts first.
 */
function FolderImport({ folder, reading, onReading, onFolder }: FolderImportProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const inputRef = useRef<HTMLInputElement>(null);
    const listId = useId();

    async function pick(files: FileList | null): Promise<void> {
        const first = files?.[0];
        if (!files || !first) return;
        onReading(true);
        try {
            const read = await readPickedFiles(Array.from(files), pathInFolder);
            onFolder({ name: chosenFolderName(first), ...read });
        } finally {
            onReading(false);
            if (inputRef.current) inputRef.current.value = '';
        }
    }

    const skillFile = folder ? skillFileOf(folder) : undefined;
    const imported = folder ? skillFromFolder(folder, new Set()) : undefined;
    const scripts = folder ? scriptsOf(folder) : [];

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3 rounded-box border border-dashed border-line-3 bg-surface px-4 py-3.5">
                <Upload aria-hidden="true" className="size-4 text-text-2" />
                <input
                    ref={(element) => {
                        inputRef.current = element;
                        // Not in React's input props: lets the person pick a whole folder.
                        if (element) element.webkitdirectory = true;
                    }}
                    type="file"
                    multiple
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={(event) => void pick(event.target.files)}
                />
                <Button
                    type="button"
                    variant="secondary"
                    loading={reading}
                    loadingLabel={t('newSkill.reading')}
                    onClick={() => inputRef.current?.click()}
                >
                    {folder ? t('newSkill.chooseAgain') : t('newSkill.choose')}
                </Button>
            </div>
            {folder && (
                <>
                    <div className="overflow-hidden rounded-box border border-line">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2.5">
                            <span id={listId} className="font-mono text-mono-sm">
                                {folder.name}/
                            </span>
                            {skillFile ? (
                                <Badge variant="ok" icon={<Check />}>
                                    {t('newSkill.found')}
                                </Badge>
                            ) : (
                                <Badge variant="err" icon={<CircleAlert />}>
                                    {t('newSkill.missing')}
                                </Badge>
                            )}
                        </div>
                        <ul aria-labelledby={listId}>
                            {folder.files.map((file) => (
                                <li
                                    key={file.path}
                                    className="flex items-center gap-3 border-t border-line px-4 py-2 first:border-t-0"
                                >
                                    <SkillFileIcon path={file.path} />
                                    <span className="min-w-0 flex-1 font-mono text-mono-sm [overflow-wrap:anywhere]">
                                        {file.path}
                                    </span>
                                    <span className="w-24 text-small text-muted-foreground">
                                        {file.text === null
                                            ? t('file.binary')
                                            : t(`file.${skillFileKind(file.path)}`)}
                                    </span>
                                    <span className="w-16 text-end text-small text-muted-foreground">
                                        {t('file.size', { size: sizeInKb(file.size) })}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    {folder.skipped.length > 0 && (
                        <p className="text-small text-muted-foreground">
                            {t('newSkill.unreadable', {
                                files: folder.skipped
                                    .map(({ path, reason }) => `${path} (${t(`skip.${reason}`)})`)
                                    .join(', '),
                            })}
                        </p>
                    )}
                    {!skillFile && (
                        <p role="alert" className="text-small text-err-text">
                            {t('newSkill.missing')}
                        </p>
                    )}
                    {imported && (
                        <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2">
                            <dt className="text-muted-foreground">{t('newSkill.name')}</dt>
                            <dd className="[overflow-wrap:anywhere]">{imported.settings.name}</dd>
                            <dt className="text-muted-foreground">{t('newSkill.whenToUse')}</dt>
                            <dd className="[overflow-wrap:anywhere]">
                                {imported.settings.description || '—'}
                            </dd>
                        </dl>
                    )}
                    {scripts.length > 0 && (
                        <Alert variant="warn">
                            <AlertDescription>
                                <Trans
                                    t={t}
                                    i18nKey="newSkill.scriptWarning"
                                    values={{ files: scripts.join(', ') }}
                                    components={{ code: <Code /> }}
                                />
                            </AlertDescription>
                        </Alert>
                    )}
                </>
            )}
        </div>
    );
}
