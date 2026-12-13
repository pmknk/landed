import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { repoPathOf, type Agent, type SkillRef } from '@landed/contracts';
import { Badge, Button, SegmentedControl, splitFrontmatter } from '@landed/design-system';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { BookOpen, Files, Plus } from 'lucide-react';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentIcon, AllCommandsBadge, agentQueries } from '../../../entities/agent';
import {
    McpServerChips,
    attachableServersOf,
    mcpServerQueries,
    type AttachableMcpServer,
} from '../../../entities/mcp-server';
import {
    useFileItemCatalog,
    useSkillCatalog,
    type CatalogSkill,
    type FileItemRow,
} from '../../../entities/skill';
import { NewAgentDialog } from '../../../features/create-agent';
import { agentFileNameOf, duplicateNameOf } from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import { LocationBadge } from '../../../shared/ui/LocationBadge';

/** A `--d` stagger step for the motion classes. */
const stagger = (d: number) => ({ '--d': d }) as CSSProperties;

/** Which agents the list shows. */
const Filter = {
    All: 'all',
    Landed: 'landed',
    Repo: 'repo',
    Global: 'global',
    Duplicates: 'duplicates',
} as const;
type Filter = (typeof Filter)[keyof typeof Filter];
const isFilter = (value: string): value is Filter =>
    (Object.values(Filter) as string[]).includes(value);

/** An agent anywhere: a Landed agent, or an agent file of a repository or a machine. */
type AgentEntry =
    | {
          readonly location: 'landed';
          readonly key: string;
          readonly name: string;
          readonly agent: Agent;
      }
    | {
          readonly location: 'repo' | 'global';
          readonly key: string;
          readonly name: string;
          readonly row: FileItemRow;
      };

/** Copies that are the same agent: the same file name, case aside. */
const duplicateKey = (entry: AgentEntry): string => duplicateNameOf('agent', entry.name);

export interface AgentsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
    /**
     * How many pipeline steps run an agent; undefined while unknown. The app passes the
     * pipeline package's counts.
     */
    readonly stepCountOf?: (agentId: string) => number | undefined;
}

/**
 * `/agents`: the `h1` "Agents", what an agent is and "New agent" (for an Owner or an Admin),
 * filters All / Landed / Repositories / Global / Duplicates, then a card per agent: a Landed
 * agent — its name, model and access, "From Landed" or "Custom", its description, its skills
 * and how many steps use it — opening its editor; an agent file of a repository
 * (`.claude/agents/<name>.md`) or of an opted-in machine (`~/.claude/agents`) — its
 * location, a change waiting in a pull request, its description and model — opening it read
 * live. A name used in two or more places shows "Duplicates" with "Merge…". Without any agent,
 * an empty state. "New agent" opens the New agent dialog, which opens
 * the new agent's editor. Titled "Agents – Landed".
 */
export function AgentsPage({ workspaceId, stepCountOf }: AgentsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('agents.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const headingId = useId();
    const [creating, setCreating] = useState(false);
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const mcpServers = useQuery(mcpServerQueries.list(api, workspaceId));
    const catalog = useSkillCatalog(workspaceId);
    const files = useFileItemCatalog(workspaceId, 'agent');
    const [filter, setFilter] = useState<Filter>(Filter.All);
    const list = agents.data?.agents;
    const all: AgentEntry[] | undefined =
        list === undefined
            ? undefined
            : [
                  ...list.map(
                      (agent): AgentEntry => ({
                          location: 'landed',
                          key: `landed:${agent.id}`,
                          name: agentFileNameOf(agent),
                          agent,
                      }),
                  ),
                  ...(files.rows ?? []).map(
                      (row): AgentEntry => ({
                          location: row.location,
                          key: row.key,
                          name: row.item.name,
                          row,
                      }),
                  ),
              ];
    const copiesOf = new Map<string, number>();
    for (const entry of all ?? []) {
        copiesOf.set(duplicateKey(entry), (copiesOf.get(duplicateKey(entry)) ?? 0) + 1);
    }
    const duplicatesOf = (entry: AgentEntry): number => {
        const count = copiesOf.get(duplicateKey(entry)) ?? 0;
        return count > 1 ? count : 0;
    };
    const shown = (all ?? [])
        .filter((entry) =>
            filter === Filter.All
                ? true
                : filter === Filter.Duplicates
                  ? duplicatesOf(entry) > 0
                  : entry.location === filter,
        )
        .sort((a, b) =>
            filter === Filter.Duplicates ? duplicateKey(a).localeCompare(duplicateKey(b)) : 0,
        );
    const count = (location: AgentEntry['location']): number | undefined =>
        all === undefined ? undefined : all.filter((entry) => entry.location === location).length;

    let content;
    if (all) {
        content =
            shown.length > 0 ? (
                <ul
                    aria-labelledby={headingId}
                    className="grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-4"
                >
                    {shown.map((entry, index) => (
                        <li key={entry.key} className="m-rise flex" style={stagger(index)}>
                            {entry.location === 'landed' ? (
                                <AgentCard
                                    agent={entry.agent}
                                    skillOf={catalog.byRef}
                                    steps={stepCountOf?.(entry.agent.id)}
                                    mcpServers={attachableServersOf(mcpServers.data)}
                                    duplicates={duplicatesOf(entry)}
                                    mergeName={canEdit ? duplicateKey(entry) : null}
                                />
                            ) : (
                                <AgentFileCard
                                    row={entry.row}
                                    duplicates={duplicatesOf(entry)}
                                    mergeName={canEdit ? duplicateKey(entry) : null}
                                />
                            )}
                        </li>
                    ))}
                </ul>
            ) : all.length > 0 ? (
                <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                    {t('agents.noneHere')}
                </p>
            ) : (
                <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                    <AgentIcon template={null} size="lg" />
                    <p className="text-h2">{t('agents.empty.heading')}</p>
                    <p className="max-w-110 text-muted-foreground">{t('agents.empty.text')}</p>
                    {canEdit && (
                        <Button type="button" size="lg" onClick={() => setCreating(true)}>
                            {t('agents.new')}
                        </Button>
                    )}
                </div>
            );
    } else if (agents.isError) {
        content = <LoadFailed onRetry={() => void agents.refetch()} />;
    } else {
        content = (
            <div
                aria-busy="true"
                className="grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-4"
            >
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-48 rounded-box" />
                <span aria-hidden="true" className="m-skel h-48 rounded-box" />
                <span aria-hidden="true" className="m-skel h-48 rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('agents.heading')}</h1>
                    <p className="text-muted-foreground">{t('agents.intro')}</p>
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
            <section aria-labelledby={headingId} className="flex flex-col gap-3">
                <h2 id={headingId} className="text-body font-semibold">
                    {t('agents.inWorkspace')}{' '}
                    {all && all.length > 0 && (
                        <span className="font-normal text-muted-foreground">{shown.length}</span>
                    )}
                </h2>
                <div className="flex flex-wrap items-center gap-3">
                    <SegmentedControl
                        legend={t('agents.location')}
                        legendHidden
                        value={filter}
                        onValueChange={(value) => setFilter(isFilter(value) ? value : Filter.All)}
                        options={[
                            { value: Filter.All, label: t('skills.filterAll'), count: all?.length },
                            {
                                value: Filter.Landed,
                                label: t('skills.filterLanded'),
                                count: count('landed'),
                            },
                            {
                                value: Filter.Repo,
                                label: t('skills.filterRepo'),
                                count: count('repo'),
                            },
                            {
                                value: Filter.Global,
                                label: t('skills.filterGlobal'),
                                count: count('global'),
                            },
                            {
                                value: Filter.Duplicates,
                                label: t('skills.filterDuplicates'),
                                count:
                                    all === undefined
                                        ? undefined
                                        : all.filter((entry) => duplicatesOf(entry) > 0).length,
                            },
                        ]}
                    />
                </div>
                {content}
            </section>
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

interface AgentCardProps {
    readonly agent: Agent;
    /** A listed skill, by its reference; undefined when it is gone. */
    readonly skillOf: (ref: SkillRef) => CatalogSkill | undefined;
    /** How many pipeline steps run it; undefined while unknown. */
    readonly steps: number | undefined;
    /** The workspace's MCP servers, for its attached ones. */
    readonly mcpServers: readonly AttachableMcpServer[];
    /** How many agents share its name, itself included; 0 when none does. */
    readonly duplicates: number;
    /** The name "Merge…" opens, for an Owner or an Admin; null without. */
    readonly mergeName: string | null;
}

/**
 * One agent: its tile, its name (the link to its editor, covering the card), model and access,
 * where it comes from, its description, its skills and how many steps use it.
 */
function AgentCard({ agent, skillOf, steps, mcpServers, duplicates, mergeName }: AgentCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const skillsId = useId();
    const skills = agent.skills.flatMap((ref) => {
        const skill = skillOf(ref);
        return skill ? [skill] : [];
    });
    return (
        <article className="relative flex w-full flex-col gap-3 rounded-panel border border-line bg-background p-4 shadow-[0_1px_2px_var(--line)] transition-[border-color,box-shadow] duration-150 hover:border-line-3 has-focus-visible:shadow-focus">
            <div className="flex items-start gap-3">
                <AgentIcon template={agent.template} />
                <div className="flex min-w-0 flex-1 flex-col">
                    <h3 className="text-[0.9375rem] leading-5 font-semibold [overflow-wrap:anywhere]">
                        <Link
                            to="/agents/$agentId"
                            params={{ agentId: agent.id }}
                            className="text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline"
                        >
                            {agent.name}
                        </Link>
                    </h3>
                    <span className="text-small text-muted-foreground">
                        {t('agents.meta', {
                            model: t(`model.${agent.model}`),
                            access: t(`access.${agent.filesAccess}`),
                        })}
                    </span>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                    <Badge className="border-line">
                        {agent.template === null ? t('agents.custom') : t('agents.fromLanded')}
                    </Badge>
                    {agent.commandsMode === 'all' && <AllCommandsBadge />}
                </div>
            </div>
            <PlaceLine
                location="landed"
                placeName=""
                duplicates={duplicates}
                mergeName={mergeName}
                name={agent.name}
            />
            {agent.description && <p className="text-text-2">{agent.description}</p>}
            <span id={skillsId} className="sr-only">
                {t('agents.skills')}
            </span>
            {skills.length > 0 ? (
                <ul aria-labelledby={skillsId} className="flex flex-wrap gap-1.5">
                    {skills.map((skill) => (
                        <li
                            key={skill.key}
                            className="inline-flex items-center gap-1.5 rounded-[6px] bg-muted-bg px-2 py-0.5 text-small text-text-2"
                        >
                            <BookOpen aria-hidden="true" className="size-3.5" strokeWidth={1.9} />
                            {skill.location === 'repo'
                                ? t('agents.repoSkill', {
                                      name: skill.name,
                                      repository: skill.repositoryKey,
                                  })
                                : skill.name}
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="text-small text-muted-foreground">{t('agents.noSkills')}</p>
            )}
            <McpServerChips attached={agent.mcpServers} servers={mcpServers} />
            <p className="mt-auto border-t border-line pt-3 text-small text-muted-foreground">
                {steps === undefined ? '\u00a0' : t('agents.usedIn', { count: steps })}
            </p>
        </article>
    );
}

interface PlaceLineProps {
    readonly location: 'landed' | 'repo' | 'global';
    readonly placeName: string;
    readonly duplicates: number;
    readonly mergeName: string | null;
    /** What the card is called, for "Merge…"'s label. */
    readonly name: string;
    readonly children?: ReactNode;
}

/** Where an agent lives, a waiting change, and its duplicates with "Merge…". */
function PlaceLine({ location, placeName, duplicates, mergeName, name, children }: PlaceLineProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <LocationBadge location={location} placeName={placeName} />
            {children}
            {duplicates > 0 && (
                <Badge icon={<Files />}>{t('skills.duplicates', { count: duplicates })}</Badge>
            )}
            {duplicates > 0 && mergeName !== null && (
                <Link
                    to="/agents/merge/$name"
                    params={{ name: mergeName }}
                    className="relative z-10 text-small text-link underline underline-offset-3"
                    aria-label={t('agents.mergeLabel', { name })}
                >
                    {t('skills.merge')}
                </Link>
            )}
        </div>
    );
}

interface AgentFileCardProps {
    readonly row: FileItemRow;
    readonly duplicates: number;
    readonly mergeName: string | null;
}

/**
 * An agent file of a repository or a machine: its tile, its name (the link to it, read live,
 * covering the card), its file, its location and a waiting change, its description and model.
 */
function AgentFileCard({ row, duplicates, mergeName }: AgentFileCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const fields = new Map(splitFrontmatter(row.content)?.fields ?? []);
    const description = fields.get('description') ?? '';
    const model = fields.get('model');
    const path =
        row.location === 'repo' ? repoPathOf(row.item) : `~/.claude/agents/${row.item.name}.md`;
    const linkClass =
        "text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline";
    return (
        <article className="relative flex w-full flex-col gap-3 rounded-panel border border-line bg-background p-4 shadow-[0_1px_2px_var(--line)] transition-[border-color,box-shadow] duration-150 hover:border-line-3 has-focus-visible:shadow-focus">
            <div className="flex items-start gap-3">
                <AgentIcon template={null} />
                <div className="flex min-w-0 flex-1 flex-col">
                    <h3 className="text-[0.9375rem] leading-5 font-semibold [overflow-wrap:anywhere]">
                        {row.location === 'repo' ? (
                            <Link
                                to="/agents/repo/$repositoryId/$name"
                                params={{ repositoryId: row.placeId, name: row.item.name }}
                                className={linkClass}
                            >
                                {fields.get('name') || row.item.name}
                            </Link>
                        ) : (
                            <Link
                                to="/agents/global/$workerId/$name"
                                params={{ workerId: row.placeId, name: row.item.name }}
                                className={linkClass}
                            >
                                {fields.get('name') || row.item.name}
                            </Link>
                        )}
                    </h3>
                    <span className="font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {path}
                    </span>
                </div>
                <Badge className="border-line">{t('agents.agentFile')}</Badge>
            </div>
            <PlaceLine
                location={row.location}
                placeName={row.placeName}
                duplicates={duplicates}
                mergeName={mergeName}
                name={row.item.name}
            >
                {row.change && <ChangeBadge change={row.change} />}
            </PlaceLine>
            {description && <p className="line-clamp-3 text-text-2">{description}</p>}
            <p className="mt-auto border-t border-line pt-3 text-small text-muted-foreground">
                {row.skipped
                    ? t('liveFile.skipped', { reason: row.skipped })
                    : model
                      ? t('agents.fileModel', { model })
                      : t(
                            row.location === 'repo'
                                ? 'agents.repoFileNote'
                                : 'agents.globalFileNote',
                        )}
            </p>
        </article>
    );
}
