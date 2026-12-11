import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { Agent, SkillRef } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { BookOpen, Plus } from 'lucide-react';
import { useId, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentIcon, agentQueries } from '../../../entities/agent';
import { useSkillCatalog, type CatalogSkill } from '../../../entities/skill';
import { NewAgentDialog } from '../../../features/create-agent';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

/** A `--d` stagger step for the motion classes. */
const stagger = (d: number) => ({ '--d': d }) as CSSProperties;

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
 * then "In this workspace" with a card per agent — its name, model and access, "From Landed"
 * or "Custom", its description, its skills and how many steps use it — each opening its
 * editor; or, without any, an empty state. "New agent" opens the New agent dialog, which opens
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
    const catalog = useSkillCatalog(workspaceId);
    const list = agents.data?.agents;

    let content;
    if (list) {
        content =
            list.length > 0 ? (
                <ul
                    aria-labelledby={headingId}
                    className="grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-4"
                >
                    {list.map((agent, index) => (
                        <li key={agent.id} className="m-rise flex" style={stagger(index)}>
                            <AgentCard
                                agent={agent}
                                skillOf={catalog.byRef}
                                steps={stepCountOf?.(agent.id)}
                            />
                        </li>
                    ))}
                </ul>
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
                    {list && list.length > 0 && (
                        <span className="font-normal text-muted-foreground">{list.length}</span>
                    )}
                </h2>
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
}

/**
 * One agent: its tile, its name (the link to its editor, covering the card), model and access,
 * where it comes from, its description, its skills and how many steps use it.
 */
function AgentCard({ agent, skillOf, steps }: AgentCardProps) {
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
                <Badge className="border-line">
                    {agent.template === null ? t('agents.custom') : t('agents.fromLanded')}
                </Badge>
            </div>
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
            <p className="mt-auto border-t border-line pt-3 text-small text-muted-foreground">
                {steps === undefined ? '\u00a0' : t('agents.usedIn', { count: steps })}
            </p>
        </article>
    );
}
