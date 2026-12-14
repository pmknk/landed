import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Agent } from '@landed/contracts';
import type { TestEnvironment } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Copy, FlaskConical, Info, Plus, Upload } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import {
    duplicateKey,
    LIBRARY_INDEX_ROOT,
    SkillIcon,
    useSkillCatalog,
    type CatalogSkill,
} from '../../../entities/skill';
import { environmentOfSkill } from '../../../entities/test';
import { NewSkillDialog, SkillStart } from '../../../features/create-skill';
import { useCopySkillIntoLanded } from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { relativeTime } from '../../../shared/lib/relative-time';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import { Code } from '../../../shared/ui/Code';
import {
    EmptyInset,
    LibraryGroups,
    NoRepositories,
    RowAction,
    sectionHeadingId,
    useLibraryPlaces,
    type LibraryRow,
    type PlacedRow,
} from '../../../widgets/library-groups';

export interface SkillsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/** The agents that list a skill; none for a Global skill, which cannot be assigned. */
function usersOf(skill: CatalogSkill, agents: readonly Agent[]): Agent[] {
    if (skill.location === 'global') return [];
    const ref = skill.ref;
    return agents.filter((agent) =>
        agent.skills.some((one) =>
            one.kind === 'landed' && ref.kind === 'landed'
                ? one.skillId === ref.skillId
                : one.kind === 'repo' &&
                  ref.kind === 'repo' &&
                  one.repositoryId === ref.repositoryId &&
                  one.folder === ref.folder,
        ),
    );
}

/** The test environment a skill describes (`kind: test-environment`), if any. */
function environmentOf(skill: CatalogSkill): TestEnvironment | null {
    return skill.location === 'landed' ? environmentOfSkill(skill.skill) : skill.row.environment;
}

/**
 * `/skills`: the `h1` "Skills", what a skill is, "Import folder" and "New skill" (for an Owner
 * or an Admin), then every skill grouped by where it lives — **Landed** (the workspace's own,
 * editable: the agents that use it, when it was edited), **Repositories** (per repository, its
 * `.claude/skills` on the main branch) and **Machines** (per opted-in worker, its
 * `~/.claude/skills`). Repository and machine skills open read live; Open and Copy into Landed
 * show on hover and focus. A skill Landed has a copy of (the same folder name) says "copied to
 * Landed". Titled "Skills – Landed".
 */
export function SkillsPage({ workspaceId }: SkillsPageProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    useDocumentTitle(t('skills.title'));
    const api = useApiClient();
    const queryClient = useQueryClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const [creating, setCreating] = useState<SkillStart | null>(null);
    const [environmentsOnly, setEnvironmentsOnly] = useState(false);
    const catalog = useSkillCatalog(workspaceId);
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const places = useLibraryPlaces(workspaceId);
    const copyInto = useCopySkillIntoLanded(workspaceId);
    const [now] = useState(() => Date.now());
    const takenFolders = new Set(catalog.landed.map(({ folder }) => folder));
    const landedKeys = new Set(catalog.landed.map(duplicateKey));
    const agentList = agents.data?.agents ?? [];

    const rowOf = (skill: CatalogSkill): LibraryRow => {
        const users = usersOf(skill, agentList).length;
        const environment = environmentOf(skill);
        const copied = skill.location !== 'landed' && landedKeys.has(duplicateKey(skill));
        const meta =
            skill.location === 'landed'
                ? t('groups.landedMeta', {
                      used: t('groups.usedBy', { count: users }),
                      time: relativeTime(skill.skill.updatedAt, now, i18n.language),
                  })
                : copied
                  ? t('groups.copiedToLanded')
                  : users > 0
                    ? t('groups.usedBy', { count: users })
                    : undefined;
        return {
            key: skill.key,
            name: skill.folder,
            mono: true,
            description: skill.description,
            searchText: skill.name,
            icon: <SkillIcon />,
            link: (children, attrs) =>
                skill.location === 'landed' ? (
                    <Link to="/skills/$skillId" params={{ skillId: skill.skill.id }} {...attrs}>
                        {children}
                    </Link>
                ) : skill.location === 'repo' ? (
                    <Link
                        to="/skills/repo/$repositoryId/$folder"
                        params={{ repositoryId: skill.repositoryId, folder: skill.folder }}
                        {...attrs}
                    >
                        {children}
                    </Link>
                ) : (
                    <Link
                        to="/skills/global/$workerId/$folder"
                        params={{ workerId: skill.workerId, folder: skill.folder }}
                        {...attrs}
                    >
                        {children}
                    </Link>
                ),
            source:
                skill.location === 'landed'
                    ? { location: 'landed' }
                    : skill.location === 'repo'
                      ? { location: 'repo', name: skill.repositoryKey }
                      : { location: 'global', name: skill.workerName },
            ...(skill.location === 'repo' && skill.change
                ? { chips: <ChangeBadge change={skill.change} /> }
                : environment !== null
                  ? {
                        chips: (
                            <Badge variant="info" icon={<FlaskConical />}>
                                {t('tests.env.badge')}
                                {environment.url ? ` · ${environment.url}` : ''}
                            </Badge>
                        ),
                    }
                  : {}),
            ...(meta === undefined ? {} : { meta }),
            ...(canEdit &&
            skill.location !== 'landed' &&
            !(skill.location === 'repo' && skill.pendingOnly)
                ? {
                      actions: (
                          <RowAction
                              icon={<Copy aria-hidden="true" className="size-3.5!" />}
                              label={t('groups.copyInto.action')}
                              ariaLabel={t('groups.copyInto.label', { name: skill.folder })}
                              onClick={() => copyInto.start(skill)}
                          />
                      ),
                  }
                : {}),
        };
    };

    const keep = (skill: CatalogSkill) => !environmentsOnly || environmentOf(skill) !== null;
    const environmentCount = (catalog.all ?? []).filter(
        (skill) => environmentOf(skill) !== null,
    ).length;
    const landed = catalog.all === undefined ? undefined : catalog.landed.filter(keep).map(rowOf);
    const placed: PlacedRow[] | undefined =
        catalog.indexQuery.data === undefined
            ? undefined
            : [
                  ...catalog.repo.filter(keep).map((skill) => ({
                      location: 'repo' as const,
                      placeId: skill.repositoryId,
                      scannedAt: skill.pendingOnly ? null : skill.row.scannedAt,
                      row: rowOf(skill),
                  })),
                  ...catalog.global.filter(keep).map((skill) => ({
                      location: 'global' as const,
                      placeId: skill.workerId,
                      scannedAt: skill.row.scannedAt,
                      row: rowOf(skill),
                  })),
              ];
    const groups = places.groupsOf(placed, {
        emptyRepo: (repository) => t('groups.skills.emptyRepo', { branch: repository.mainBranch }),
        emptyMachine: () => t('groups.skills.emptyMachine'),
        machineDetail: '~/.claude',
    });

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('skills.heading')}</h1>
                    <p className="text-muted-foreground">{t('groups.skills.intro')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('readOnly')}
                        </p>
                    )}
                    <Button
                        type="button"
                        variant="secondary"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(SkillStart.Import)}
                    >
                        <Upload aria-hidden="true" className="size-3.5!" />
                        {t('skills.import')}
                    </Button>
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(SkillStart.Blank)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('skills.new')}
                    </Button>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    aria-pressed={environmentsOnly}
                    onClick={() => setEnvironmentsOnly((on) => !on)}
                    className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-small transition-colors focus-visible:shadow-focus focus-visible:outline-none ${environmentsOnly ? 'border-info-text bg-info-bg text-info-text' : 'border-line bg-background text-foreground hover:border-line-3'}`}
                >
                    <FlaskConical aria-hidden="true" className="size-3.5" />
                    {t('tests.env.filter')}
                    <span className="text-muted-foreground">{environmentCount}</span>
                </button>
                <span className="text-small text-muted-foreground">
                    {t('tests.env.filterNote')}
                </span>
            </div>
            <LibraryGroups
                page="skills"
                texts={{
                    search: t('skills.search'),
                    notes: {
                        landed: t('groups.notes.landed'),
                        repositories: t('groups.skills.repoNote'),
                        machines: t('groups.skills.machineNote'),
                    },
                    showAll: (count) => t('groups.skills.showAll', { count }),
                }}
                landed={landed}
                repositories={groups.repositories}
                machines={groups.machines}
                empty={{
                    landed: (
                        <EmptyInset
                            icon={<SkillIcon />}
                            title={t('groups.skills.emptyLanded')}
                            text={t('groups.skills.emptyLandedText')}
                            action={
                                canEdit && (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setCreating(SkillStart.Blank)}
                                    >
                                        <Plus aria-hidden="true" className="size-3.5!" />
                                        {t('skills.new')}
                                    </Button>
                                )
                            }
                        />
                    ),
                    repositories: <NoRepositories text={t('groups.skills.noRepositories')} />,
                    machines: (
                        <EmptyInset
                            icon={<SkillIcon />}
                            title={t('groups.noMachineItems')}
                            text={t('groups.skills.noMachinesText')}
                            action={
                                <p className="text-small text-muted-foreground">
                                    {t('groups.fillsItself')}
                                </p>
                            }
                        />
                    ),
                }}
            />
            <p className="flex gap-2 text-small text-muted-foreground">
                <Info aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                <span>
                    <Trans t={t} i18nKey="skills.note" components={{ code: <Code /> }} />
                </span>
            </p>
            {copyInto.dialog}
            {canEdit && (
                <NewSkillDialog
                    workspaceId={workspaceId}
                    open={creating !== null}
                    onOpenChange={(open) => {
                        if (!open) setCreating(null);
                    }}
                    initialStart={creating ?? SkillStart.Import}
                    takenFolders={takenFolders}
                    onShowRepoSkills={() => {
                        setCreating(null);
                        const heading = document.getElementById(sectionHeadingId('repositories'));
                        heading?.scrollIntoView({ block: 'start' });
                        heading?.focus({ preventScroll: true });
                    }}
                    onCreated={(skill) =>
                        void navigate({ to: '/skills/$skillId', params: { skillId: skill.id } })
                    }
                    onCreatedInRepo={({ repositoryId, folder }) => {
                        void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
                        void navigate({
                            to: '/skills/repo/$repositoryId/$folder',
                            params: { repositoryId, folder },
                        });
                    }}
                />
            )}
        </div>
    );
}
