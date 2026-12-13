import { useQuery, type QueryKey } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    Agent,
    MAX_PROJECT_DESCRIPTION_LENGTH,
    Project,
    type Role,
    Skill,
    TicketDetail,
    TicketStatus,
    UpdateAgentInput,
    UpdateProjectInput,
    UpdateSkillInput,
    ProposalKind,
    type ChatSuggestion,
    type PipelineChangeOp,
} from '@landed/contracts';
import { Badge, Button, Spinner } from '@landed/design-system';
import { agentQueries, skillQueries } from '@landed/web-library';
import { projectQueries } from '@landed/web-projects';
import { useAnnounce, useApiClient, type ApiClient } from '@landed/web-shell';
import { ticketQueries } from '@landed/web-tickets';
import { Bot, BookOpen, Check, FileText, FolderGit2, Plus, RotateCw, Undo2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { Diff } from './Diff';
import { applyFailureOf, useApplySuggestion, type ApplyFailure } from '../api/apply-suggestion';
import type { ChainStep } from '../model/chain';
import { canEditLibrary } from '../model/roles';
import { CreateItemCard } from './CreateItemCard';
import { PipelineChangeCard } from './PipelineChangeCard';
import { DismissedSuggestion } from './SuggestionShell';
import { ProposalCard, StateBadge } from './ProposalCard';
import { useProposalActions } from '../model/proposal-actions';

const ws = (workspaceId: string) => `/workspaces/${encodeURIComponent(workspaceId)}`;

export interface SuggestionCardProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly suggestion: ChatSuggestion;
    /** The person's role: who may edit the item sees Apply. */
    readonly role: Role | undefined;
    /** Its place in its answer's chain, when its answer has more than one suggestion. */
    readonly step?: ChainStep;
}

/**
 * One change Claude suggested, as a card: what it is about (a link to the item), why, a diff of
 * the item's text as it is now against the suggested one, and Apply for a person who may edit
 * the item. Apply saves with the item's normal editing API on the version shown, so it makes a
 * normal new version; when the item changed meanwhile (409) the card says so and offers Reload.
 */
export function SuggestionCard(props: SuggestionCardProps) {
    const { suggestion } = props;
    if (suggestion.dismissed) return <DismissedSuggestion suggestion={suggestion} />;
    if (
        ProposalKind.safeParse(suggestion.kind).success ||
        (suggestion.kind === 'pipelineChange' && usesBlockRefs(suggestion.ops))
    ) {
        return (
            <ProposalCard
                workspaceId={props.workspaceId}
                conversationId={props.conversationId}
                suggestion={suggestion}
                step={props.step}
            />
        );
    }
    return (
        <div className="grid gap-1">
            <OriginalCard {...props} />
            <ServerState suggestion={suggestion} />
        </div>
    );
}

function usesBlockRefs(ops: readonly PipelineChangeOp[]): boolean {
    return ops.some(
        (op) => (op.op === 'addBlock' || op.op === 'changeBlock') && op.blockRef !== undefined,
    );
}

/**
 * What the API did with an original suggestion: Undo when it applied it and kept what it was,
 * why it failed, or that it was undone.
 */
function ServerState({ suggestion }: { readonly suggestion: ChatSuggestion }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const actions = useProposalActions();
    const [busy, setBusy] = useState(false);
    if (suggestion.error !== null) {
        return (
            <p role="alert" className="rounded-sm bg-err-bg px-2 py-1 text-small text-err-text">
                {suggestion.error}
            </p>
        );
    }
    if (suggestion.undone) {
        return <p className="text-small text-muted-foreground">{t('proposal.undoneLine')}</p>;
    }
    if (!suggestion.applied || !suggestion.canUndo || actions === null) return null;
    return (
        <div className="flex items-center justify-end gap-2 text-small">
            <StateBadge suggestion={suggestion} />
            <Button
                size="sm"
                variant="secondary"
                disabled={busy || actions.busy}
                onClick={() => {
                    setBusy(true);
                    void actions
                        .undo([suggestion.id])
                        .catch(() => undefined)
                        .finally(() => setBusy(false));
                }}
            >
                {busy ? <Spinner className="size-3.5" /> : <Undo2 aria-hidden="true" />}
                {t('proposal.undo')}
            </Button>
        </div>
    );
}

/** The original suggestions' cards. */
function OriginalCard(props: SuggestionCardProps) {
    const { suggestion } = props;
    switch (suggestion.kind) {
        case 'agentInstructions':
            return <AgentInstructionsCard {...props} suggestion={suggestion} />;
        case 'skillBody':
            return <SkillBodyCard {...props} suggestion={suggestion} />;
        case 'addSkillToAgent':
            return <AddSkillCard {...props} suggestion={suggestion} />;
        case 'ticketDescription':
            return <TicketDescriptionCard {...props} suggestion={suggestion} />;
        case 'pipelineNote':
            return <PipelineNoteCard {...props} suggestion={suggestion} />;
        case 'pipelineChange':
            return <PipelineChangeCard {...props} step={props.step} suggestion={suggestion} />;
        case 'createSkill':
        case 'createAgent':
            return <CreateItemCard {...props} step={props.step} suggestion={suggestion} />;
        default:
            return null;
    }
}

type Of<K extends ChatSuggestion['kind']> = SuggestionCardProps & {
    readonly suggestion: Extract<ChatSuggestion, { kind: K }>;
};

function AgentInstructionsCard({
    workspaceId,
    suggestion,
    role,
    ...rest
}: Of<'agentInstructions'>) {
    const api = useApiClient();
    const query = useQuery(agentQueries.detail(api, workspaceId, suggestion.agentId));
    const agent = query.data;
    return (
        <CardFrame
            {...rest}
            workspaceId={workspaceId}
            suggestion={suggestion}
            icon={<Bot aria-hidden="true" />}
            to={`/agents/${suggestion.agentId}`}
            loading={query.isPending}
            missing={query.isError}
            before={agent?.instructions ?? null}
            after={suggestion.newText}
            readOnly={canEditLibrary(role) ? null : 'libraryRole'}
            unchanged={agent !== undefined && agent.instructions === suggestion.newText}
            itemKeys={[
                agentQueries.detail(api, workspaceId, suggestion.agentId).queryKey,
                ['agents'],
            ]}
            reload={() => void query.refetch()}
            save={
                agent === undefined
                    ? null
                    : (client) =>
                          saveAgent(client, workspaceId, agent, {
                              instructions: suggestion.newText,
                          })
            }
        />
    );
}

function SkillBodyCard({ workspaceId, suggestion, role, ...rest }: Of<'skillBody'>) {
    const api = useApiClient();
    const query = useQuery(skillQueries.detail(api, workspaceId, suggestion.skillId));
    const skill = query.data;
    return (
        <CardFrame
            {...rest}
            workspaceId={workspaceId}
            suggestion={suggestion}
            icon={<BookOpen aria-hidden="true" />}
            to={`/skills/${suggestion.skillId}`}
            loading={query.isPending}
            missing={query.isError}
            before={skill?.body ?? null}
            after={suggestion.newText}
            readOnly={canEditLibrary(role) ? null : 'libraryRole'}
            unchanged={skill !== undefined && skill.body === suggestion.newText}
            itemKeys={[
                skillQueries.detail(api, workspaceId, suggestion.skillId).queryKey,
                ['skills'],
            ]}
            reload={() => void query.refetch()}
            save={
                skill === undefined
                    ? null
                    : async (client) => {
                          const saved = await client.put(
                              `${ws(workspaceId)}/skills/${encodeURIComponent(skill.id)}`,
                              UpdateSkillInput.parse({ ...skill, body: suggestion.newText }),
                              Skill,
                          );
                          return saved.version;
                      }
            }
        />
    );
}

function AddSkillCard({ workspaceId, suggestion, role, ...rest }: Of<'addSkillToAgent'>) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const query = useQuery(agentQueries.detail(api, workspaceId, suggestion.agentId));
    const agent = query.data;
    const already =
        agent?.skills.some((ref) => ref.kind === 'landed' && ref.skillId === suggestion.skillId) ??
        false;
    return (
        <CardFrame
            {...rest}
            workspaceId={workspaceId}
            suggestion={suggestion}
            icon={<Plus aria-hidden="true" />}
            to={`/agents/${suggestion.agentId}`}
            loading={query.isPending}
            missing={query.isError}
            before={null}
            after={null}
            detail={t('suggestion.addSkillDetail', {
                skill: suggestion.skillName ?? suggestion.skillId,
                agent: suggestion.title,
            })}
            readOnly={canEditLibrary(role) ? null : 'libraryRole'}
            unchanged={already}
            itemKeys={[
                agentQueries.detail(api, workspaceId, suggestion.agentId).queryKey,
                ['agents'],
            ]}
            reload={() => void query.refetch()}
            save={
                agent === undefined
                    ? null
                    : (client) =>
                          saveAgent(client, workspaceId, agent, {
                              skills: [
                                  ...agent.skills,
                                  { kind: 'landed', skillId: suggestion.skillId },
                              ],
                          })
            }
        />
    );
}

function TicketDescriptionCard({ workspaceId, suggestion, ...rest }: Of<'ticketDescription'>) {
    const api = useApiClient();
    const projectId = suggestion.projectId ?? '';
    const number = suggestion.number ?? 0;
    const detail = ticketQueries.detail(api, workspaceId, projectId, number);
    const query = useQuery({ ...detail, enabled: projectId !== '' && number > 0 });
    const ticket = query.data;
    const before = ticket?.description ?? null;
    return (
        <CardFrame
            {...rest}
            workspaceId={workspaceId}
            suggestion={suggestion}
            icon={<FileText aria-hidden="true" />}
            to={`/projects/${projectId}/tickets/${number}`}
            loading={query.isPending && projectId !== ''}
            missing={query.isError || projectId === ''}
            before={before}
            after={suggestion.newText}
            readOnly={
                ticket !== undefined && ticket.status !== TicketStatus.enum.draft
                    ? 'notDraft'
                    : null
            }
            unchanged={before === suggestion.newText}
            itemKeys={[detail.queryKey]}
            reload={() => void query.refetch()}
            save={
                ticket === undefined
                    ? null
                    : async (client) => {
                          // Tickets have no version: the description must still be the one shown.
                          const now = await client.get(
                              `${ws(workspaceId)}/projects/${encodeURIComponent(projectId)}/tickets/${number}`,
                              TicketDetail,
                          );
                          if (now.description !== ticket.description) throw new ChangedMeanwhile();
                          await client.put(
                              `${ws(workspaceId)}/projects/${encodeURIComponent(projectId)}/tickets/${number}`,
                              {
                                  title: now.title,
                                  description: suggestion.newText,
                                  type: now.type,
                                  labels: now.labels,
                                  repos: now.repos,
                              },
                              TicketDetail,
                          );
                          return null;
                      }
            }
        />
    );
}

function PipelineNoteCard({ workspaceId, suggestion, role, ...rest }: Of<'pipelineNote'>) {
    const api = useApiClient();
    const query = useQuery(projectQueries.detail(api, workspaceId, suggestion.projectId));
    const project = query.data;
    const before = project?.description ?? null;
    const after =
        before === null
            ? null
            : before.trim() === ''
              ? suggestion.text
              : `${before.trimEnd()}\n\n${suggestion.text}`;
    return (
        <CardFrame
            {...rest}
            workspaceId={workspaceId}
            suggestion={suggestion}
            icon={<FolderGit2 aria-hidden="true" />}
            to={`/projects/${suggestion.projectId}/pipeline`}
            loading={query.isPending}
            missing={query.isError}
            before={before}
            after={after}
            readOnly={
                !canEditLibrary(role)
                    ? 'projectRole'
                    : after !== null && after.length > MAX_PROJECT_DESCRIPTION_LENGTH
                      ? 'tooLong'
                      : null
            }
            unchanged={false}
            itemKeys={[
                projectQueries.detail(api, workspaceId, suggestion.projectId).queryKey,
                ['projects'],
            ]}
            reload={() => void query.refetch()}
            save={
                project === undefined || after === null
                    ? null
                    : async (client) => {
                          const saved = await client.put(
                              `${ws(workspaceId)}/projects/${encodeURIComponent(project.id)}`,
                              UpdateProjectInput.parse({ ...project, description: after }),
                              Project,
                          );
                          return saved.version;
                      }
            }
        />
    );
}

/** Saves an agent with some settings changed, on the version shown; its new version. */
async function saveAgent(
    client: ApiClient,
    workspaceId: string,
    agent: Agent,
    change: Partial<Agent>,
): Promise<number> {
    const saved = await client.put(
        `${ws(workspaceId)}/agents/${encodeURIComponent(agent.id)}`,
        UpdateAgentInput.parse({ ...agent, ...change }),
        Agent,
    );
    return saved.version;
}

/** A ticket's description changed after the card showed it. */
class ChangedMeanwhile extends Error {}

/** Why a person cannot apply a suggestion. */
type ReadOnly = 'libraryRole' | 'projectRole' | 'notDraft' | 'tooLong';

interface CardFrameProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly suggestion: ChatSuggestion;
    readonly icon: ReactNode;
    readonly to: string;
    readonly loading: boolean;
    readonly missing: boolean;
    readonly before: string | null;
    readonly after: string | null;
    readonly detail?: string;
    readonly readOnly: ReadOnly | null;
    readonly unchanged: boolean;
    readonly itemKeys: readonly QueryKey[];
    readonly reload: () => void;
    readonly save: ((client: ApiClient) => Promise<number | null>) | null;
}

function CardFrame({
    workspaceId,
    conversationId,
    suggestion,
    icon,
    to,
    loading,
    missing,
    before,
    after,
    detail,
    readOnly,
    unchanged,
    itemKeys,
    reload,
    save,
}: CardFrameProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const announce = useAnnounce();
    const titleId = useId();
    const [failure, setFailure] = useState<ApplyFailure | null>(null);
    const [version, setVersion] = useState<number | null>(null);
    const apply = useApplySuggestion({
        workspaceId,
        conversationId,
        suggestionId: suggestion.id,
        itemKeys,
        save: async (client) => {
            if (save === null) throw new Error('Nothing to save.');
            return save(client);
        },
    });
    const applied = suggestion.applied || apply.isSuccess;

    const onApply = async () => {
        setFailure(null);
        try {
            const saved = await apply.mutateAsync();
            setVersion(saved);
            announce(
                saved === null
                    ? t('suggestion.applied')
                    : t('suggestion.appliedVersion', { version: saved }),
                { snackbar: 'ok' },
            );
        } catch (error) {
            setFailure(error instanceof ChangedMeanwhile ? 'conflict' : applyFailureOf(error));
        }
    };

    return (
        <article
            aria-labelledby={titleId}
            className="grid gap-2 rounded-ctl border border-line-2 bg-raised p-3 text-small"
        >
            <header className="flex min-w-0 items-start gap-2">
                <span className="mt-0.5 text-muted-foreground [&>svg]:size-4">{icon}</span>
                <div className="min-w-0 flex-1">
                    <p className="text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
                        {t(`suggestion.kind.${suggestion.kind}`)}
                    </p>
                    <h4 id={titleId} className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                        <Link to={to} className="text-foreground hover:underline">
                            {suggestion.title}
                        </Link>
                    </h4>
                </div>
                {applied && (
                    <Badge variant="ok">
                        <Check aria-hidden="true" className="size-3" />
                        {t('suggestion.appliedBadge')}
                    </Badge>
                )}
            </header>
            {suggestion.reason !== '' && <p className="text-text-2">{suggestion.reason}</p>}
            {detail !== undefined && <p>{detail}</p>}
            {loading ? (
                <p className="flex items-center gap-2 text-muted-foreground">
                    <Spinner className="size-3.5" />
                    {t('suggestion.loading')}
                </p>
            ) : missing ? (
                <p className="text-err-text">{t('suggestion.missing')}</p>
            ) : (
                !applied &&
                before !== null &&
                after !== null && <Diff before={before} after={after} />
            )}
            {!applied && !loading && !missing && (
                <footer className="flex flex-wrap items-center justify-end gap-2">
                    {failure !== null && (
                        <span role="alert" className="me-auto text-err-text">
                            {t(`suggestion.failure.${failure}`)}
                        </span>
                    )}
                    {readOnly !== null ? (
                        <span className="me-auto text-muted-foreground">
                            {t(`suggestion.readOnly.${readOnly}`)}
                        </span>
                    ) : unchanged ? (
                        <span className="me-auto text-muted-foreground">
                            {t('suggestion.unchanged')}
                        </span>
                    ) : null}
                    {failure === 'conflict' && (
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                setFailure(null);
                                reload();
                            }}
                        >
                            <RotateCw aria-hidden="true" />
                            {t('suggestion.reload')}
                        </Button>
                    )}
                    {readOnly === null && !unchanged && save !== null && (
                        <Button
                            size="sm"
                            onClick={() => void onApply()}
                            disabled={apply.isPending}
                            aria-describedby={titleId}
                        >
                            {apply.isPending && <Spinner className="size-3.5" />}
                            {t('suggestion.apply')}
                        </Button>
                    )}
                </footer>
            )}
            {applied && version !== null && (
                <p className="text-ok-text">{t('suggestion.appliedVersion', { version })}</p>
            )}
        </article>
    );
}
