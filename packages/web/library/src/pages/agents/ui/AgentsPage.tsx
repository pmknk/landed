import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Agent, SkillRef } from '@landed/contracts';
import { Button, splitFrontmatter } from '@landed/design-system';
import { useApiClient, useDocumentTitle } from '@landed/web-shell';
import { BookOpen, Copy, Play, Plus, TerminalSquare } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentIcon, AllCommandsBadge, agentQueries } from '../../../entities/agent';
import {
    McpServerChips,
    attachableServersOf,
    mcpServerQueries,
} from '../../../entities/mcp-server';
import { useFileItemCatalog, useSkillCatalog, type FileItemRow } from '../../../entities/skill';
import { NewAgentDialog } from '../../../features/create-agent';
import {
    agentFileNameOf,
    duplicateNameOf,
    mappedAgentOf,
    useCopyFileIntoLanded,
} from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { toolNamesOf } from '../../../shared/lib/scanned-agent';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import {
    EmptyInset,
    LibraryGroups,
    NoRepositories,
    RowAction,
    useLibraryPlaces,
    type LibraryRow,
    type PlacedRow,
} from '../../../widgets/library-groups';
import { AgentTestDialog, type AgentTestSubject } from './AgentTestDialog';

export interface AgentsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
    /**
     * How many pipeline steps run an agent; undefined while unknown. The app passes the
     * pipeline package's counts.
     */
    readonly stepCountOf?: (agentId: string) => number | undefined;
}

/** A small chip of what an agent brings: its commands or its skills. */
function BringsChip({
    icon,
    tone,
    children,
}: {
    readonly icon: ReactNode;
    readonly tone: string;
    readonly children: ReactNode;
}) {
    return (
        <span
            className={`inline-flex items-center gap-1 rounded-[6px] px-1.5 py-px text-[0.6875rem] ${tone}`}
        >
            {icon}
            {children}
        </span>
    );
}

/**
 * `/agents`: the `h1` "Agents", what an agent is and "New agent" (for an Owner or an Admin),
 * then every agent grouped by where it lives — **Landed** (the workspace's own, editable: its
 * model and access, the MCP servers, commands and skills it brings, how many steps use it),
 * **Repositories** (per repository, its `.claude/agents` on the main branch, or one muted line
 * when it has none) and **Machines** (per opted-in worker, its `~/.claude/agents`). Every row
 * has Open and Test run on hover and focus (a machine's agent runs only on its own worker);
 * repository and machine agents also Copy into Landed. Titled "Agents – Landed".
 */
export function AgentsPage({ workspaceId, stepCountOf }: AgentsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    useDocumentTitle(t('agents.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const [creating, setCreating] = useState(false);
    const [testing, setTesting] = useState<AgentTestSubject | null>(null);
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const mcpServers = useQuery(mcpServerQueries.list(api, workspaceId));
    const catalog = useSkillCatalog(workspaceId);
    const files = useFileItemCatalog(workspaceId, 'agent');
    const places = useLibraryPlaces(workspaceId);
    const copyInto = useCopyFileIntoLanded(workspaceId, 'agent');
    const list = agents.data?.agents;
    const servers = attachableServersOf(mcpServers.data);
    const landedNames = new Set(
        (list ?? []).map((agent) => duplicateNameOf('agent', agentFileNameOf(agent))),
    );
    // An agent file's skills by folder: a Landed skill of that folder wins over a repository's.
    const skillRefOf = (folder: string): SkillRef | undefined =>
        catalog.landed.find((skill) => skill.folder === folder)?.ref ??
        catalog.repo.find((skill) => skill.folder === folder)?.ref;
    const workerName = (workerId: string): string =>
        places.workers?.find(({ id }) => id === workerId)?.name ?? workerId.slice(0, 8);

    const skillsChip = (count: number) =>
        count > 0 && (
            <BringsChip
                icon={<BookOpen aria-hidden="true" className="size-3" strokeWidth={1.9} />}
                tone="bg-muted-bg text-text-2"
            >
                {t('groups.agents.skills', { count })}
            </BringsChip>
        );
    const testAction = (name: string, subject: () => AgentTestSubject | null) => (
        <RowAction
            icon={<Play aria-hidden="true" className="size-3.5!" />}
            label={t('groups.agents.testRun')}
            ariaLabel={t('groups.agents.testRunLabel', { name })}
            onClick={() => setTesting(subject())}
        />
    );

    const landed: LibraryRow[] | undefined = list?.map((agent: Agent) => {
        const steps = stepCountOf?.(agent.id);
        const commands =
            agent.commandsMode === 'all' ? (
                <AllCommandsBadge />
            ) : (
                agent.commands.length > 0 && (
                    <BringsChip
                        icon={
                            <TerminalSquare
                                aria-hidden="true"
                                className="size-3"
                                strokeWidth={1.9}
                            />
                        }
                        tone="bg-warn-bg text-warn-text"
                    >
                        {agent.commands.length === 1
                            ? agent.commands[0]
                            : t('groups.agents.commands', { count: agent.commands.length })}
                    </BringsChip>
                )
            );
        return {
            key: `landed:${agent.id}`,
            name: agent.name,
            description: agent.description,
            searchText: agent.instructions,
            icon: <AgentIcon template={agent.template} />,
            hint: t('agents.meta', {
                model: t(`model.${agent.model}`),
                access: t(`access.${agent.filesAccess}`),
            }),
            link: (children, attrs) => (
                <Link to="/agents/$agentId" params={{ agentId: agent.id }} {...attrs}>
                    {children}
                </Link>
            ),
            chips: (
                <>
                    <McpServerChips
                        attached={agent.mcpServers}
                        servers={servers}
                        size="xs"
                        label={t('groups.agents.mcpLabel', { name: agent.name })}
                    />
                    {commands}
                    {skillsChip(agent.skills.length)}
                </>
            ),
            source: { location: 'landed' },
            ...(steps === undefined ? {} : { meta: t('agents.usedIn', { count: steps }) }),
            actions: testAction(agent.name, () => ({
                name: agent.name,
                settings: agent,
                text: t('groups.agents.testLanded'),
            })),
        };
    });

    const fileRow = (row: FileItemRow): LibraryRow => {
        const { name } = row.item;
        const fields = new Map(splitFrontmatter(row.content)?.fields ?? []);
        const skills = toolNamesOf(fields.get('skills') ?? '').length;
        const model = fields.get('model');
        const copied = landedNames.has(duplicateNameOf('agent', name));
        const meta = copied
            ? t('groups.copiedToLanded')
            : model
              ? t('agents.fileModel', { model })
              : undefined;
        const subject = (): AgentTestSubject | null => {
            const mapped = mappedAgentOf(row.content, name, skillRefOf);
            if (mapped === undefined) return null;
            return {
                name,
                settings: mapped.input,
                text:
                    row.location === 'global'
                        ? t('groups.agents.testMachine', { worker: workerName(row.placeId) })
                        : t('groups.agents.testRepo', { repository: row.placeName }),
                ...(row.location === 'global' ? { onlyWorkerId: row.placeId } : {}),
            };
        };
        return {
            key: row.key,
            name,
            mono: true,
            description: row.skipped
                ? t('liveFile.skipped', { reason: row.skipped })
                : (fields.get('description') ?? ''),
            searchText: row.content,
            icon: <AgentIcon template={null} />,
            link: (children, attrs) =>
                row.location === 'repo' ? (
                    <Link
                        to="/agents/repo/$repositoryId/$name"
                        params={{ repositoryId: row.placeId, name }}
                        {...attrs}
                    >
                        {children}
                    </Link>
                ) : (
                    <Link
                        to="/agents/global/$workerId/$name"
                        params={{ workerId: row.placeId, name }}
                        {...attrs}
                    >
                        {children}
                    </Link>
                ),
            chips: (
                <>
                    {row.change && <ChangeBadge change={row.change} />}
                    {skillsChip(skills)}
                </>
            ),
            source: { location: row.location, name: row.placeName },
            ...(meta === undefined ? {} : { meta }),
            actions: (
                <>
                    {!row.pendingOnly && !row.skipped && testAction(name, subject)}
                    {canEdit && !row.pendingOnly && (
                        <RowAction
                            icon={<Copy aria-hidden="true" className="size-3.5!" />}
                            label={t('groups.copyInto.action')}
                            ariaLabel={t('groups.copyInto.label', { name })}
                            disabled={!copyInto.ready}
                            onClick={() => copyInto.start(row.key)}
                        />
                    )}
                </>
            ),
        };
    };

    const placed: PlacedRow[] | undefined = files.rows?.map((row) => ({
        location: row.location,
        placeId: row.placeId,
        scannedAt: row.pendingOnly ? null : row.scannedAt,
        row: fileRow(row),
    }));
    const groups = places.groupsOf(placed, {
        emptyRepo: (repository) => t('groups.agents.emptyRepo', { branch: repository.mainBranch }),
        emptyMachine: () => t('groups.agents.emptyMachine'),
        machineDetail: '~/.claude',
    });

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('agents.heading')}</h1>
                    <p className="text-muted-foreground">{t('groups.agents.intro')}</p>
                </div>
                <div className="flex items-center gap-3">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('readOnly')}
                        </p>
                    )}
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(true)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('agents.new')}
                    </Button>
                </div>
            </div>
            <LibraryGroups
                page="agents"
                texts={{
                    search: t('groups.agents.search'),
                    notes: {
                        landed: t('groups.notes.landed'),
                        repositories: t('groups.agents.repoNote'),
                        machines: t('groups.agents.machineNote'),
                    },
                    showAll: (count) => t('groups.agents.showAll', { count }),
                }}
                landed={landed}
                repositories={groups.repositories}
                machines={groups.machines}
                empty={{
                    landed: (
                        <EmptyInset
                            icon={<AgentIcon template={null} />}
                            title={t('agents.empty.heading')}
                            text={t('agents.empty.text')}
                            action={
                                canEdit && (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setCreating(true)}
                                    >
                                        <Plus aria-hidden="true" className="size-3.5!" />
                                        {t('agents.new')}
                                    </Button>
                                )
                            }
                        />
                    ),
                    repositories: <NoRepositories text={t('groups.agents.noRepositories')} />,
                    machines: (
                        <EmptyInset
                            icon={<AgentIcon template={null} />}
                            title={t('groups.noMachineItems')}
                            text={t('groups.agents.noMachinesText')}
                            action={
                                <p className="text-small text-muted-foreground">
                                    {t('groups.fillsItself')}
                                </p>
                            }
                        />
                    ),
                }}
            />
            {copyInto.dialog}
            <AgentTestDialog
                workspaceId={workspaceId}
                subject={testing}
                onClose={() => setTesting(null)}
            />
            {canEdit && (
                <NewAgentDialog
                    workspaceId={workspaceId}
                    open={creating}
                    onOpenChange={setCreating}
                    onCreated={(agent) =>
                        void navigate({ to: '/agents/$agentId', params: { agentId: agent.id } })
                    }
                />
            )}
        </div>
    );
}
