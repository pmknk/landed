import type { RepoScan, ScannedSkill } from '@landed/contracts';
import { Alert, AlertDescription, Badge, Button } from '@landed/design-system';
import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
    RepoJobStatus,
    RepoPicker,
    type RepoJobState,
    type RepoPlace,
} from '../../../entities/test-run';
import { isScript } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { settingsOfScannedSkill, scannedScripts } from '../../../shared/lib/scanned-skill';
import { Code } from '../../../shared/ui/Code';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';

/** How a found skill comes into Landed: a copy, or linked to the repository. */
export const ImportMode = { Copy: 'copy', Linked: 'linked' } as const;
export type ImportMode = (typeof ImportMode)[keyof typeof ImportMode];

/** Each found skill's choice, by its path. */
export type ImportPicks = Readonly<Record<string, { selected: boolean; mode: ImportMode }>>;

export interface RepoSkillImportProps {
    readonly workspaceId: string;
    readonly place: RepoPlace;
    readonly onPlace: (place: RepoPlace) => void;
    readonly scan: RepoScan | null;
    readonly state: RepoJobState;
    readonly onScan: () => void;
    readonly picks: ImportPicks;
    readonly onPicks: (picks: ImportPicks) => void;
    readonly takenFolders: ReadonlySet<string>;
    /** Paths of the repository already linked to a skill. */
    readonly linkedPaths: ReadonlySet<string>;
}

/**
 * "From a repository": a repository (and its worker), "Find skills" reads its main branch on
 * the worker, then each skill found with a checkbox — its name, "when to use it", files, a
 * warning for scripts and "Already in Landed" — and Copy or Linked.
 */
export function RepoSkillImport({
    workspaceId,
    place,
    onPlace,
    scan,
    state,
    onScan,
    picks,
    onPicks,
    takenFolders,
    linkedPaths,
}: RepoSkillImportProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const listId = useId();
    const running = state.kind === 'running';
    return (
        <div className="flex flex-col gap-4">
            <RepoPicker
                workspaceId={workspaceId}
                value={place}
                onChange={onPlace}
                disabled={running}
            />
            <div className="flex flex-wrap items-center gap-3">
                <Button
                    type="button"
                    variant="secondary"
                    disabled={place.repositoryId === null || place.workerId === null}
                    loading={running}
                    loadingLabel={t('repoImport.scanning')}
                    onClick={onScan}
                >
                    {scan === null ? t('repoImport.scan') : t('repoImport.scanAgain')}
                </Button>
                <span className="text-small text-muted-foreground">{t('repoImport.mainOnly')}</span>
            </div>
            <RepoJobStatus state={state} workingLabel={t('repoImport.scanning')} />
            {scan !== null && scan.skills.length === 0 && (
                <p className="text-muted-foreground">
                    <Trans
                        t={t}
                        i18nKey="repoImport.noSkills"
                        values={{ branch: scan.mainBranch }}
                        components={{ code: <Code /> }}
                    />
                </p>
            )}
            {scan !== null && scan.skills.length > 0 && (
                <div className="flex flex-col gap-2">
                    <h3 id={listId} className="font-medium">
                        {t('repoImport.found', {
                            count: scan.skills.length,
                            branch: scan.mainBranch,
                            commit: scan.headCommit.slice(0, 7),
                        })}
                    </h3>
                    <ul
                        aria-labelledby={listId}
                        className="overflow-hidden rounded-box border border-line"
                    >
                        {scan.skills.map((skill) => (
                            <FoundSkill
                                key={skill.path}
                                skill={skill}
                                pick={
                                    picks[skill.path] ?? { selected: false, mode: ImportMode.Copy }
                                }
                                onPick={(pick) => onPicks({ ...picks, [skill.path]: pick })}
                                taken={takenFolders.has(skill.folder)}
                                linked={linkedPaths.has(skill.path)}
                            />
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

function FoundSkill({
    skill,
    pick,
    onPick,
    taken,
    linked,
}: {
    readonly skill: ScannedSkill;
    readonly pick: { selected: boolean; mode: ImportMode };
    readonly onPick: (pick: { selected: boolean; mode: ImportMode }) => void;
    readonly taken: boolean;
    readonly linked: boolean;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const checkId = useId();
    const modeName = useId();
    const settings = settingsOfScannedSkill(skill, new Set());
    const scripts = scannedScripts(skill, isScript);
    const readable = settings !== undefined;
    return (
        <li className="flex flex-col gap-2 border-t border-line px-3.5 py-3 first:border-t-0">
            <div className="flex items-start gap-3">
                <input
                    id={checkId}
                    type="checkbox"
                    checked={pick.selected}
                    disabled={!readable}
                    onChange={(event) => onPick({ ...pick, selected: event.target.checked })}
                    className={`${NATIVE_CHOICE} mt-1`}
                />
                <label htmlFor={checkId} className="flex min-w-0 flex-1 cursor-pointer flex-col">
                    <span className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{settings?.name ?? skill.folder}</span>
                        <span className="font-mono text-mono-sm text-muted-foreground">
                            {skill.path}
                        </span>
                        {linked ? (
                            <Badge variant="info">{t('repoImport.alreadyLinked')}</Badge>
                        ) : (
                            taken && <Badge>{t('repoImport.alreadyInLanded')}</Badge>
                        )}
                    </span>
                    {settings?.description && (
                        <span className="text-small text-text-2 [overflow-wrap:anywhere]">
                            {settings.description}
                        </span>
                    )}
                    <span className="text-small text-muted-foreground">
                        {t('repoImport.files', {
                            count: skill.files.length,
                            commit: skill.commit.slice(0, 7),
                        })}
                    </span>
                </label>
            </div>
            {!readable && (
                <p className="ms-7 text-small text-err-text">{t('repoImport.noSkillMd')}</p>
            )}
            {skill.skipped.length > 0 && (
                <p className="ms-7 text-small text-muted-foreground [overflow-wrap:anywhere]">
                    {t('repoImport.skipped', {
                        files: skill.skipped
                            .map(
                                ({ path, reason }) => `${path} (${t(`repoImport.skip.${reason}`)})`,
                            )
                            .join(', '),
                    })}
                </p>
            )}
            {scripts.length > 0 && (
                <Alert variant="warn" className="ms-7">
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
            {pick.selected && (
                <fieldset className="ms-7 flex flex-wrap items-center gap-x-4 gap-y-1 border-0 p-0">
                    <legend className="sr-only">
                        {t('repoImport.mode', { name: skill.folder })}
                    </legend>
                    {([ImportMode.Copy, ImportMode.Linked] as const).map((mode) => (
                        <label key={mode} className="flex cursor-pointer items-start gap-2">
                            <input
                                type="radio"
                                name={modeName}
                                checked={pick.mode === mode}
                                onChange={() => onPick({ ...pick, mode })}
                                className={NATIVE_CHOICE}
                            />
                            <span className="flex flex-col">
                                <span className="font-medium">{t(`repoImport.modes.${mode}`)}</span>
                                <span className="text-small text-muted-foreground">
                                    {t(`repoImport.modes.${mode}Text`)}
                                </span>
                            </span>
                        </label>
                    ))}
                </fieldset>
            )}
        </li>
    );
}
