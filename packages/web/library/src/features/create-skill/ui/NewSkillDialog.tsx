import {
    CreateSkillInput,
    LibraryErrorCode,
    SkillInvocation,
    type Skill,
    type SkillSource,
} from '@landed/contracts';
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
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Check, CircleAlert, File, FolderOpen, Sparkles, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { SkillFileIcon, skillFileKind } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { freeName } from '../../../shared/lib/slug';
import {
    chosenFolderName,
    kilobytes,
    pathInFolder,
    readTextFiles,
} from '../../../shared/lib/text-files';
import { ChoiceCard } from '../../../shared/ui/ChoiceCard';
import { Code } from '../../../shared/ui/Code';
import { useCreateSkill } from '../api/create-skill.mutation';
import { useRepoScan, type RepoPlace } from '../../../entities/test-run';
import { createInputOfScannedSkill } from '../../../shared/lib/scanned-skill';
import { ImportMode, RepoSkillImport, type ImportPicks } from './RepoSkillImport';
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
    /** Where the workspace's linked skills are read from, to say a found skill is linked. */
    readonly linkedSources?: readonly SkillSource[];
    /** Once the skill exists, e.g. to open its editor. */
    readonly onCreated: (skill: Skill) => void;
}

/**
 * "New skill": "Import a folder" (a folder with SKILL.md, read in the browser: its files, the
 * name and "when to use it" from SKILL.md, and a warning when it has a script), "From a
 * repository" (skills found on a workspace repository's main branch by a worker, each copied
 * or linked) or "Start blank"; "Draft from your docs" is shown as coming soon. One skill is
 * handed on once saved, to open its editor.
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

type Failure = 'failed' | 'folderTaken' | 'invalid' | 'partly';

function NewSkillForm({
    workspaceId,
    initialStart = SkillStart.Import,
    takenFolders,
    linkedSources = [],
    onCreated,
    close,
}: Omit<NewSkillDialogProps, 'open' | 'onOpenChange'> & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const create = useCreateSkill(workspaceId);
    const startName = useId();
    const [start, setStart] = useState<SkillStart>(initialStart);
    const [folder, setFolder] = useState<SkillFolder | null>(null);
    const [reading, setReading] = useState(false);
    const [failure, setFailure] = useState<Failure | null>(null);

    const [place, setPlace] = useState<RepoPlace>({ repositoryId: null, workerId: null });
    const repoScan = useRepoScan(workspaceId);
    const [picks, setPicks] = useState<ImportPicks>({});
    const [importing, setImporting] = useState(false);
    const scan = repoScan.scan;
    const picked = (scan?.skills ?? []).filter((skill) => picks[skill.path]?.selected === true);
    const linkedPaths = new Set(
        linkedSources
            .filter(({ repositoryId }) => repositoryId === place.repositoryId)
            .map(({ path }) => path),
    );

    const imported = folder ? skillFromFolder(folder, takenFolders) : undefined;
    const ready =
        start === SkillStart.Blank ||
        (start === SkillStart.Import && !!imported) ||
        (start === SkillStart.Repository && picked.length > 0);

    /** Saves every skill picked from the repository, one by one, each as a copy or linked. */
    async function importFromRepository(): Promise<void> {
        const repositoryId = place.repositoryId;
        if (repositoryId === null || importing) return;
        setImporting(true);
        const taken = new Set(takenFolders);
        const made: Skill[] = [];
        try {
            for (const skill of picked) {
                const mode = picks[skill.path]?.mode ?? ImportMode.Copy;
                const input = createInputOfScannedSkill(
                    skill,
                    taken,
                    mode === ImportMode.Linked ? { repositoryId } : null,
                );
                if (input === undefined || !CreateSkillInput.safeParse(input).success) {
                    setFailure('invalid');
                    return;
                }
                const saved = await create.mutateAsync(input);
                taken.add(saved.folderName);
                made.push(saved);
            }
            announce(t('repoImport.imported', { count: made.length }), { snackbar: 'ok' });
            close();
            const only = made.length === 1 ? made[0] : undefined;
            if (only !== undefined) onCreated(only);
        } catch {
            setFailure(made.length > 0 ? 'partly' : 'failed');
        } finally {
            setImporting(false);
        }
    }

    async function submit(): Promise<void> {
        if (create.isPending || !ready) return;
        setFailure(null);
        if (start === SkillStart.Repository) return importFromRepository();
        const input: CreateSkillInput =
            start === SkillStart.Import && imported
                ? imported
                : {
                      name: t('newSkill.blankName'),
                      folderName: freeName(t('newSkill.blankFolder'), takenFolders),
                      description: t('newSkill.blankDescription'),
                      invocation: SkillInvocation.enum.auto,
                      body: `# ${t('newSkill.blankName')}\n\n`,
                      files: [],
                      source: null,
                  };
        if (!CreateSkillInput.safeParse(input).success) {
            setFailure('invalid');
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
                    <RepoSkillImport
                        workspaceId={workspaceId}
                        place={place}
                        onPlace={(next) => {
                            setPlace(next);
                            setPicks({});
                        }}
                        scan={scan}
                        state={repoScan.state}
                        onScan={() => {
                            if (place.repositoryId !== null && place.workerId !== null) {
                                setPicks({});
                                repoScan.start({
                                    repositoryId: place.repositoryId,
                                    workerId: place.workerId,
                                });
                            }
                        }}
                        picks={picks}
                        onPicks={setPicks}
                        takenFolders={takenFolders}
                        linkedPaths={linkedPaths}
                    />
                )}
                {failure && (
                    <Alert variant="err">
                        <AlertDescription>
                            {failure === 'folderTaken'
                                ? t('newSkill.folderTaken', { folder: imported?.folderName ?? '' })
                                : failure === 'invalid'
                                  ? t('newSkill.invalid')
                                  : failure === 'partly'
                                    ? t('repoImport.partly')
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
                    disabled={!ready}
                    loading={create.isPending || importing}
                    loadingLabel=""
                >
                    {start === SkillStart.Import
                        ? t('newSkill.importAndEdit')
                        : start === SkillStart.Repository
                          ? t('repoImport.import', { count: picked.length })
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
            const read = await readTextFiles(Array.from(files), pathInFolder);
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
                                        {t(`file.${skillFileKind(file.path)}`)}
                                    </span>
                                    <span className="w-16 text-end text-small text-muted-foreground">
                                        {t('file.size', { size: kilobytes(file.content) })}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                    {folder.skipped.length > 0 && (
                        <p className="text-small text-muted-foreground">
                            {t('newSkill.unreadable', { files: folder.skipped.join(', ') })}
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
                            <dd className="[overflow-wrap:anywhere]">{imported.name}</dd>
                            <dt className="text-muted-foreground">{t('newSkill.whenToUse')}</dt>
                            <dd className="[overflow-wrap:anywhere]">
                                {imported.description || '—'}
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
