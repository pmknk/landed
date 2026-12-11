import {
    skillMarkdownOf,
    UpdateSkillInput,
    type Skill,
    type SkillSettings,
    type SkillSource,
} from '@landed/contracts';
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
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    RepoJobStatus,
    useOnlineWorkerFor,
    useRepoScan,
    useRepositoryName,
} from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { folderChanges, noFolderChanges } from '../../../shared/lib/folder-changes';
import { settingsOfScannedSkill } from '../../../shared/lib/scanned-skill';
import { TextDiff } from '../../../shared/ui/TextDiff';
import { useUpdateSkill } from '../api/update-skill.mutation';
import { FolderChangesList } from './FolderChangesList';

export interface SyncSkillDialogProps {
    readonly workspaceId: string;
    readonly skill: Skill;
    readonly source: SkillSource;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The skill as saved with the repository's folder, as a new version. */
    readonly onSynced: (skill: Skill) => void;
}

/**
 * "Sync now": reads the linked folder from the repository's main branch on an online worker,
 * shows what would change (SKILL.md as a diff, the other files by path) and saves it as a new
 * version with the folder's commit. The skill keeps its folder name in Landed.
 */
export function SyncSkillDialog({ open, onOpenChange, ...props }: SyncSkillDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[46rem] gap-0 p-0">
                {open && <SyncSteps {...props} close={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function SyncSteps({
    workspaceId,
    skill,
    source,
    onSynced,
    close,
}: Omit<SyncSkillDialogProps, 'open' | 'onOpenChange'> & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateSkill(workspaceId, skill.id);
    const repoScan = useRepoScan(workspaceId);
    const workerId = useOnlineWorkerFor(workspaceId, source.repositoryId);
    const repository = useRepositoryName(workspaceId, source.repositoryId);
    const [failed, setFailed] = useState(false);
    const started = useRef(false);

    useEffect(() => {
        if (started.current || workerId === null) return;
        started.current = true;
        repoScan.start({ repositoryId: source.repositoryId, workerId });
    }, [workerId, repoScan, source.repositoryId]);

    const found = repoScan.scan?.skills.find(({ path }) => path === source.path);
    const scanned = found ? settingsOfScannedSkill(found, new Set()) : undefined;
    const next: SkillSettings | undefined = scanned && { ...scanned, folderName: skill.folderName };
    const before = skillMarkdownOf(skill);
    const after = next ? skillMarkdownOf(next) : '';
    const files = next ? folderChanges(skill.files, next.files) : null;
    const same =
        next !== undefined &&
        files !== null &&
        before === after &&
        next.name === skill.name &&
        noFolderChanges(files);

    async function apply(): Promise<void> {
        if (next === undefined || found === undefined || update.isPending) return;
        setFailed(false);
        const parsed = UpdateSkillInput.safeParse({
            ...next,
            version: skill.version,
            source: { ...source, commit: found.commit },
        });
        if (!parsed.success) return setFailed(true);
        try {
            const saved = await update.mutateAsync(parsed.data);
            announce(t('repoSync.synced'), { snackbar: 'ok' });
            onSynced(saved);
            close();
        } catch {
            setFailed(true);
        }
    }

    const scanDone = repoScan.scan !== null;
    return (
        <>
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('repoSync.title')}</DialogTitle>
                <DialogDescription>
                    {t('repoSync.description', {
                        place: `${repository ?? t('skills.unknownRepository')}/${source.path}`,
                    })}
                </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 px-6 py-5">
                {workerId === null && !scanDone && (
                    <p role="status" className="text-small text-warn-text">
                        {t('repoImport.noWorkerOnline')}
                    </p>
                )}
                <RepoJobStatus state={repoScan.state} workingLabel={t('repoImport.scanning')} />
                {scanDone && found === undefined && (
                    <Alert variant="warn">
                        <AlertDescription>
                            {t('repoSync.gone', {
                                path: source.path,
                                branch: repoScan.scan?.mainBranch ?? '',
                            })}
                        </AlertDescription>
                    </Alert>
                )}
                {found !== undefined && next === undefined && (
                    <Alert variant="warn">
                        <AlertDescription>{t('repoImport.noSkillMd')}</AlertDescription>
                    </Alert>
                )}
                {same && (
                    <p role="status" className="text-text-2">
                        {t('repoSync.upToDate', { commit: found?.commit.slice(0, 7) ?? '' })}
                    </p>
                )}
                {next !== undefined && files !== null && !same && (
                    <>
                        <p className="text-small text-text-2">
                            {t('repoSync.changes', {
                                from: source.commit.slice(0, 7),
                                to: found?.commit.slice(0, 7) ?? '',
                            })}
                        </p>
                        {next.name !== skill.name && (
                            <section className="flex flex-col gap-1.5">
                                <h3 className="text-small font-semibold">{t('skill.name')}</h3>
                                <TextDiff before={skill.name} after={next.name} />
                            </section>
                        )}
                        <section className="flex flex-col gap-1.5">
                            <h3 className="text-small font-semibold">SKILL.md</h3>
                            {before === after ? (
                                <p className="text-small text-muted-foreground">
                                    {t('repoSync.skillMdSame')}
                                </p>
                            ) : (
                                <TextDiff before={before} after={after} />
                            )}
                        </section>
                        <section className="flex flex-col gap-1.5">
                            <h3 className="text-small font-semibold">{t('repoSync.otherFiles')}</h3>
                            <FolderChangesList changes={files} />
                        </section>
                        {found !== undefined && found.skipped.length > 0 && (
                            <p className="text-small text-warn-text">
                                {t('repoSync.skipped', {
                                    files: found.skipped.map(({ path }) => path).join(', '),
                                })}
                            </p>
                        )}
                    </>
                )}
                {failed && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>{t('repoSync.failed')}</AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {same || found === undefined ? t('close') : t('cancel')}
                </Button>
                {next !== undefined && !same && (
                    <Button
                        type="button"
                        loading={update.isPending}
                        loadingLabel={t('repoSync.applying')}
                        onClick={() => void apply()}
                    >
                        {t('repoSync.apply')}
                    </Button>
                )}
            </DialogFooter>
        </>
    );
}
