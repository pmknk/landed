import {
    ExportAfter,
    ExportSkillSpec,
    REPO_SKILLS_DIR,
    SKILL_FILE_NAME,
    skillMarkdownOf,
    UpdateSkillInput,
    type Skill,
    type SkillExportResult,
    type SkillSettings,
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
    Field,
    Input,
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { ExternalLink } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
    RepoJobStatus,
    RepoPicker,
    useRepositoryName,
    useSkillExport,
    type RepoPlace,
} from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { folderChanges } from '../../../shared/lib/folder-changes';
import { Code } from '../../../shared/ui/Code';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';
import { TextDiff } from '../../../shared/ui/TextDiff';
import { useUpdateSkill } from '../api/update-skill.mutation';
import { FolderChangesList } from './FolderChangesList';

export interface SaveToRepoDialogProps {
    readonly workspaceId: string;
    /** The skill as last saved: what is written. */
    readonly skill: Skill;
    /** Whether the editor holds changes that are not saved, which are not written. */
    readonly dirty: boolean;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The skill once linked to the folder it was saved to. */
    readonly onLinked: (skill: Skill) => void;
}

/** The settings of a skill, without its id, version and dates. */
const settingsOf = (skill: Skill): SkillSettings => ({
    name: skill.name,
    folderName: skill.folderName,
    description: skill.description,
    invocation: skill.invocation,
    body: skill.body,
    files: skill.files.map(({ path, content }) => ({ path, content })),
});

/**
 * "Save to repository": writes the skill's folder to a repository on a worker, on the branch
 * `landed/skill-<folder>` in a throwaway worktree, then commits, pushes that branch or also
 * opens a pull request. First only reads the path on the main branch: when it has files, shows
 * what would change with Replace and Cancel. The result names the branch, commit and pull
 * request; "Link after saving" makes the skill follow the folder.
 */
export function SaveToRepoDialog({ open, onOpenChange, ...props }: SaveToRepoDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[44rem] gap-0 p-0">
                {open && <SaveSteps {...props} close={() => onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

type Step = 'pick' | 'checking' | 'confirm' | 'saving' | 'done';

function SaveSteps({
    workspaceId,
    skill,
    dirty,
    onLinked,
    close,
}: Omit<SaveToRepoDialogProps, 'open' | 'onOpenChange'> & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateSkill(workspaceId, skill.id);
    const dry = useSkillExport(workspaceId);
    const real = useSkillExport(workspaceId);
    const afterName = useId();
    const [place, setPlace] = useState<RepoPlace>({ repositoryId: null, workerId: null });
    const [path, setPath] = useState(`${REPO_SKILLS_DIR}/${skill.folderName}`);
    const [after, setAfter] = useState<ExportAfter>(ExportAfter.enum.pr);
    const [draft, setDraft] = useState(true);
    const [link, setLink] = useState(false);
    const [step, setStep] = useState<Step>('pick');
    const [pathError, setPathError] = useState<string | undefined>(undefined);
    const [linkFailed, setLinkFailed] = useState(false);
    const [linked, setLinked] = useState(false);
    const repository = useRepositoryName(workspaceId, place.repositoryId);
    const linkedOnce = useRef(false);

    function specOf(dryRun: boolean): ExportSkillSpec | null {
        const parsed = ExportSkillSpec.safeParse({
            skill: settingsOf(skill),
            path,
            after,
            draft,
            dryRun,
        });
        if (!parsed.success) {
            setPathError(t('repoExport.badPath'));
            return null;
        }
        setPathError(undefined);
        return parsed.data;
    }

    function check(): void {
        if (place.repositoryId === null || place.workerId === null) return;
        const spec = specOf(true);
        if (spec === null) return;
        setStep('checking');
        dry.start({ repositoryId: place.repositoryId, workerId: place.workerId }, spec);
    }

    function save(): void {
        if (place.repositoryId === null || place.workerId === null) return;
        const spec = specOf(false);
        if (spec === null) return;
        setStep('saving');
        real.start({ repositoryId: place.repositoryId, workerId: place.workerId }, spec);
    }

    // The dry run is over: replace nothing without asking.
    useEffect(() => {
        if (step !== 'checking' || dry.result === null) return;
        if (dry.result.existing.length === 0 && dry.result.existingSkipped.length === 0) save();
        else setStep('confirm');
        // `save` reads the current choices; it only runs when the dry run's answer arrives.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, dry.result]);

    // Saved: link the skill to the folder, when asked, at the commit made.
    useEffect(() => {
        if (step !== 'saving' || real.result === null) return;
        setStep('done');
        announce(t('repoExport.saved'), { snackbar: 'ok' });
        const commit = real.result.commit;
        if (!link || linkedOnce.current || place.repositoryId === null || commit === null) return;
        linkedOnce.current = true;
        const input = UpdateSkillInput.safeParse({
            ...settingsOf(skill),
            version: skill.version,
            source: { kind: 'repository', repositoryId: place.repositoryId, path, commit },
        });
        if (!input.success) return setLinkFailed(true);
        update.mutate(input.data, {
            onSuccess: (saved) => {
                setLinked(true);
                onLinked(saved);
            },
            onError: () => setLinkFailed(true),
        });
        // Runs once, when the job's answer arrives.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [step, real.result]);

    const state = step === 'checking' ? dry.state : step === 'saving' ? real.state : null;
    const jobFailed = state !== null && (state.kind === 'failed' || state.kind === 'startFailed');
    // A job that failed leaves the form as it was, to change and save again.
    const busy = (step === 'checking' || step === 'saving') && !jobFailed;

    return (
        <>
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('repoExport.title')}</DialogTitle>
                <DialogDescription>
                    {t('repoExport.description', { name: skill.name })}
                </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                {(step === 'pick' || busy || jobFailed) && step !== 'done' && (
                    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
                        {dirty && (
                            <Alert variant="warn">
                                <AlertDescription>{t('repoExport.unsaved')}</AlertDescription>
                            </Alert>
                        )}
                        <RepoPicker
                            workspaceId={workspaceId}
                            value={place}
                            onChange={setPlace}
                            disabled={busy}
                        />
                        <Field
                            label={t('repoExport.path')}
                            description={t('repoExport.pathHint')}
                            error={pathError}
                        >
                            <Input
                                value={path}
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono"
                                onChange={(event) => setPath(event.target.value)}
                            />
                        </Field>
                        <div
                            role="radiogroup"
                            aria-label={t('repoExport.after')}
                            className="flex flex-col gap-2"
                        >
                            <p aria-hidden="true" className="text-small font-medium">
                                {t('repoExport.after')}
                            </p>
                            {ExportAfter.options.map((option) => (
                                <label
                                    key={option}
                                    className="flex cursor-pointer items-start gap-2.5"
                                >
                                    <input
                                        type="radio"
                                        name={afterName}
                                        checked={after === option}
                                        onChange={() => setAfter(option)}
                                        className={NATIVE_CHOICE}
                                    />
                                    <span className="flex flex-col">
                                        {t(`repoExport.afters.${option}`)}
                                        <span className="text-small text-muted-foreground">
                                            <Trans
                                                t={t}
                                                i18nKey={`repoExport.afters.${option}Text`}
                                                values={{
                                                    branch: `landed/skill-${skill.folderName}`,
                                                }}
                                                components={{ code: <Code /> }}
                                            />
                                        </span>
                                    </span>
                                </label>
                            ))}
                        </div>
                        {after === ExportAfter.enum.pr && (
                            <label className="flex cursor-pointer items-start gap-2.5">
                                <input
                                    type="checkbox"
                                    checked={draft}
                                    onChange={(event) => setDraft(event.target.checked)}
                                    className={NATIVE_CHOICE}
                                />
                                {t('repoExport.draft')}
                            </label>
                        )}
                        <label className="flex cursor-pointer items-start gap-2.5">
                            <input
                                type="checkbox"
                                checked={link}
                                onChange={(event) => setLink(event.target.checked)}
                                className={NATIVE_CHOICE}
                            />
                            <span className="flex flex-col">
                                {t('repoExport.link')}
                                <span className="text-small text-muted-foreground">
                                    {t('repoExport.linkText')}
                                </span>
                            </span>
                        </label>
                    </fieldset>
                )}
                {state !== null && (
                    <RepoJobStatus
                        state={state}
                        workingLabel={
                            step === 'checking' ? t('repoExport.checking') : t('repoExport.saving')
                        }
                    />
                )}
                {step === 'confirm' && dry.result !== null && (
                    <ExistingFolder result={dry.result} skill={skill} path={path} />
                )}
                {step === 'done' && real.result !== null && (
                    <ExportDone
                        result={real.result}
                        repository={repository}
                        linked={linked}
                        linkFailed={linkFailed}
                        linking={update.isPending}
                    />
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                {step === 'done' ? (
                    <Button type="button" onClick={close}>
                        {t('close')}
                    </Button>
                ) : step === 'confirm' ? (
                    <>
                        <Button type="button" variant="secondary" onClick={() => setStep('pick')}>
                            {t('cancel')}
                        </Button>
                        <Button type="button" onClick={save}>
                            {t('repoExport.replace')}
                        </Button>
                    </>
                ) : (
                    <>
                        <Button type="button" variant="secondary" onClick={close}>
                            {t('cancel')}
                        </Button>
                        <Button
                            type="button"
                            disabled={place.repositoryId === null || place.workerId === null}
                            loading={busy}
                            loadingLabel={t('repoExport.saving')}
                            onClick={check}
                        >
                            {t('repoExport.save')}
                        </Button>
                    </>
                )}
            </DialogFooter>
        </>
    );
}

/** The path has files on the main branch already: what saving would change in them. */
function ExistingFolder({
    result,
    skill,
    path,
}: {
    readonly result: SkillExportResult;
    readonly skill: Skill;
    readonly path: string;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const existingMd = result.existing.find(({ path: file }) => file === SKILL_FILE_NAME);
    const others = result.existing.filter(({ path: file }) => file !== SKILL_FILE_NAME);
    const changes = folderChanges(others, skill.files);
    return (
        <div className="flex flex-col gap-4">
            <Alert variant="warn" role="alert">
                <AlertDescription>
                    <Trans
                        t={t}
                        i18nKey="repoExport.exists"
                        values={{ path }}
                        components={{ code: <Code /> }}
                    />
                </AlertDescription>
            </Alert>
            <section className="flex flex-col gap-1.5">
                <h3 className="text-small font-semibold">SKILL.md</h3>
                <TextDiff before={existingMd?.content ?? ''} after={skillMarkdownOf(skill)} />
            </section>
            <section className="flex flex-col gap-1.5">
                <h3 className="text-small font-semibold">{t('repoSync.otherFiles')}</h3>
                <FolderChangesList changes={changes} />
            </section>
            {result.existingSkipped.length > 0 && (
                <p className="text-small text-warn-text">
                    {t('repoExport.existingSkipped', {
                        files: result.existingSkipped.map(({ path: file }) => file).join(', '),
                    })}
                </p>
            )}
        </div>
    );
}

/** Branch, commit and pull request of a saved skill, and whether it is linked now. */
function ExportDone({
    result,
    repository,
    linked,
    linkFailed,
    linking,
}: {
    readonly result: SkillExportResult;
    readonly repository: string | null;
    readonly linked: boolean;
    readonly linkFailed: boolean;
    readonly linking: boolean;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <div role="status" className="flex flex-col gap-4">
            <p className="text-text">
                {result.committed
                    ? t('repoExport.done', { repository: repository ?? '' })
                    : t('repoExport.nothingToCommit')}
            </p>
            <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2 text-small">
                <dt className="text-muted-foreground">{t('repoExport.branch')}</dt>
                <dd>
                    <Code>{result.branch}</Code>
                    {result.pushed && result.remote !== null && (
                        <span className="ml-2 text-muted-foreground">
                            {t('repoExport.pushedTo', { remote: result.remote })}
                        </span>
                    )}
                </dd>
                {result.commit !== null && (
                    <>
                        <dt className="text-muted-foreground">{t('repoExport.commit')}</dt>
                        <dd>
                            <Code>{result.commit.slice(0, 7)}</Code>
                        </dd>
                    </>
                )}
                {result.pr !== null && (
                    <>
                        <dt className="text-muted-foreground">{t('repoExport.pr')}</dt>
                        <dd>
                            <a
                                href={result.pr.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-link underline underline-offset-3 [overflow-wrap:anywhere]"
                            >
                                {result.pr.number === null
                                    ? result.pr.url
                                    : t('repoExport.prNumber', { number: result.pr.number })}
                                <ExternalLink aria-hidden="true" className="size-3.5" />
                                <span className="sr-only">{t('opensInNewTab')}</span>
                            </a>
                        </dd>
                    </>
                )}
            </dl>
            {linking && <p className="text-small text-text-2">{t('repoExport.linking')}</p>}
            {linked && (
                <Alert>
                    <AlertDescription>{t('repoExport.linkedNote')}</AlertDescription>
                </Alert>
            )}
            {linkFailed && (
                <Alert variant="err">
                    <AlertDescription>{t('repoExport.linkFailed')}</AlertDescription>
                </Alert>
            )}
        </div>
    );
}
