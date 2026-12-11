import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Agent, Skill } from '@landed/contracts';
import {
    Badge,
    Button,
    SegmentedControl,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { useShownWorkspace } from '@landed/web-onboarding';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { GitBranch, Info, Plus, RefreshCw, Upload } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { isScript, SkillIcon, skillQueries } from '../../../entities/skill';
import { useRepositoryName } from '../../../entities/test-run';
import { useCheckForChanges, type RepoChange } from '../../../features/check-skill-changes';
import { NewSkillDialog, SkillStart } from '../../../features/create-skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { Code } from '../../../shared/ui/Code';

/** Where the listed skills come from: written in Landed, or linked to a repository's folder. */
const Source = { All: 'all', Workspace: 'workspace', Repository: 'repository' } as const;
type Source = (typeof Source)[keyof typeof Source];

export interface SkillsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/skills`: the `h1` "Skills", what a skill is, "Import folder" and "New skill" (for an Owner or
 * an Admin), a source filter, then a table of the workspace's skills — name and "when to use
 * it" (the link to its editor), source, how many files and scripts, and the agents that use it
 * — and a note on repository skills. Titled "Skills – Landed".
 */
export function SkillsPage({ workspaceId }: SkillsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('skills.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const workspace = useShownWorkspace();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const [source, setSource] = useState<Source>(Source.All);
    const [creating, setCreating] = useState<SkillStart | null>(null);
    const skills = useQuery(skillQueries.list(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const all = skills.data?.skills;
    const linked = (all ?? []).filter((skill) => skill.source !== null);
    const list = all?.filter((skill) =>
        source === Source.All ? true : (skill.source !== null) === (source === Source.Repository),
    );
    const takenFolders = new Set((all ?? []).map(({ folderName }) => folderName));
    const changes = useCheckForChanges(workspaceId);
    const changedCount = Object.values(changes.result?.bySkill ?? {}).filter(
        (change) => change === 'changed',
    ).length;

    let content;
    if (list && list.length === 0 && all && all.length > 0) {
        content = (
            <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                {t('skills.noneHere')}
            </p>
        );
    } else if (list && list.length === 0) {
        content = (
            <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                <SkillIcon size="lg" />
                <p className="text-h2">{t('skills.empty.heading')}</p>
                <p className="max-w-110 text-muted-foreground">{t('skills.empty.text')}</p>
            </div>
        );
    } else if (list) {
        content = (
            <Table>
                <TableCaption hidden>
                    {t('skills.tableCaption', { workspace: workspace.name })}
                </TableCaption>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-[42%]">{t('skills.skill')}</TableHead>
                        <TableHead>{t('skills.source')}</TableHead>
                        <TableHead>{t('skills.files')}</TableHead>
                        <TableHead>{t('skills.usedBy')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {list.map((skill) => (
                        <SkillRow
                            key={skill.id}
                            workspaceId={workspaceId}
                            skill={skill}
                            agents={agents.data?.agents ?? []}
                            change={changes.result?.bySkill[skill.id] ?? null}
                        />
                    ))}
                </TableBody>
            </Table>
        );
    } else if (skills.isError) {
        content = <LoadFailed onRetry={() => void skills.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
                <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
            </div>
        );
    }

    const count = all?.length;

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('skills.heading')}</h1>
                    <p className="text-muted-foreground">{t('skills.intro')}</p>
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
            <div className="flex flex-wrap items-center justify-between gap-3">
                <SegmentedControl
                    legend={t('skills.source')}
                    legendHidden
                    value={source}
                    onValueChange={(value) =>
                        setSource(
                            value === Source.Workspace || value === Source.Repository
                                ? value
                                : Source.All,
                        )
                    }
                    options={[
                        { value: Source.All, label: t('skills.sourceAll'), count },
                        {
                            value: Source.Workspace,
                            label: t('skills.sourceWorkspace'),
                            count: count === undefined ? undefined : count - linked.length,
                        },
                        {
                            value: Source.Repository,
                            label: t('skills.sourceRepositories'),
                            count: all === undefined ? undefined : linked.length,
                        },
                    ]}
                />
                {linked.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3">
                        <p role="status" className="text-small text-muted-foreground">
                            {changes.check.isPending
                                ? t('skills.checking')
                                : changes.check.isError
                                  ? t('skills.checkFailed')
                                  : changes.result === null
                                    ? null
                                    : changedCount > 0
                                      ? t('skills.changedCount', { count: changedCount })
                                      : t('skills.noChanges')}
                            {changes.result !== null &&
                                !changes.check.isPending &&
                                changes.result.unread.length > 0 &&
                                ` ${t('skills.unread', { repositories: changes.result.unread.join(', ') })}`}
                        </p>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={changes.check.isPending}
                            onClick={() => changes.check.mutate(linked)}
                        >
                            <RefreshCw aria-hidden="true" className="size-3.5!" />
                            {t('skills.checkChanges')}
                        </Button>
                    </div>
                )}
            </div>
            {content}
            <p className="flex gap-2 text-small text-muted-foreground">
                <Info aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                <span>
                    <Trans t={t} i18nKey="skills.note" components={{ code: <Code /> }} />
                </span>
            </p>
            {canEdit && (
                <NewSkillDialog
                    workspaceId={workspaceId}
                    open={creating !== null}
                    onOpenChange={(open) => {
                        if (!open) setCreating(null);
                    }}
                    initialStart={creating ?? SkillStart.Import}
                    takenFolders={takenFolders}
                    linkedSources={linked.flatMap(({ source: from }) => (from ? [from] : []))}
                    onCreated={(skill) =>
                        void navigate({ to: '/skills/$skillId', params: { skillId: skill.id } })
                    }
                />
            )}
        </div>
    );
}

interface SkillRowProps {
    readonly workspaceId: string;
    readonly skill: Skill;
    readonly agents: readonly Agent[];
    /** What the last "Check for changes" said of a linked skill. */
    readonly change: RepoChange | null;
}

/** One skill: its book, its name (the row's link) and "when to use it", source, files, agents. */
function SkillRow({ workspaceId, skill, agents, change }: SkillRowProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const repository = useRepositoryName(workspaceId, skill.source?.repositoryId ?? null);
    const files = skill.files.length + 1;
    const scripts = skill.files.filter(({ path }) => isScript(path)).length;
    const usedBy = agents.filter((agent) => agent.skillIds.includes(skill.id));
    return (
        <TableRow>
            <TableCell>
                <span className="flex items-center gap-3">
                    <SkillIcon />
                    <span className="flex min-w-0 flex-col">
                        <TableRowLink asChild>
                            <Link to="/skills/$skillId" params={{ skillId: skill.id }}>
                                {skill.name}
                            </Link>
                        </TableRowLink>
                        {skill.description && (
                            <span className="line-clamp-1 text-small text-muted-foreground">
                                {skill.description}
                            </span>
                        )}
                    </span>
                </span>
            </TableCell>
            <TableCell label={t('skills.source')}>
                {skill.source === null ? (
                    t('skills.sourceWorkspace')
                ) : (
                    <span className="flex flex-wrap items-center gap-1.5">
                        <GitBranch aria-hidden="true" className="size-3.5 flex-none text-muted" />
                        <span className="break-all">
                            {repository ?? t('skills.unknownRepository')}
                        </span>
                        {change === 'changed' && (
                            <Badge variant="warn">{t('skills.changedInRepo')}</Badge>
                        )}
                        {change === 'missing' && (
                            <Badge variant="err">{t('skills.goneFromRepo')}</Badge>
                        )}
                    </span>
                )}
            </TableCell>
            <TableCell label={t('skills.files')}>
                {scripts > 0
                    ? t('skills.filesWithScripts', { count: scripts, files })
                    : t('skills.filesCount', { count: files })}
            </TableCell>
            <TableCell label={t('skills.usedBy')}>
                {usedBy.length > 0 ? (
                    usedBy.map((agent) => agent.name).join(', ')
                ) : (
                    <span className="text-muted-foreground">{t('skills.nobody')}</span>
                )}
            </TableCell>
        </TableRow>
    );
}
