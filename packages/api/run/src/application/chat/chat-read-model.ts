import {
    applyPipelineChange,
    CHAT_RUN_LOG_PAGE,
    CHAT_STEP_PROMPT_LENGTH,
    ChatRunLogQuery,
    ChatRunSummaryQuery,
    MAX_CHAT_SUMMARY_TICKETS,
    catalogOfLibrary,
    ChatSuggestionCheckInput,
    ChatTicketsQuery,
    emptyPipelineGraph,
    JobKind,
    maskCredentials,
    nodeTitle,
    pipelineProblems,
    SkillFolderName,
    TicketStatus,
    type Block,
    type ChatSuggestionCheck,
    type InboxList,
    type TicketDetail,
    type TicketLibrary,
    type TicketSummary,
} from '@landed/contracts';
import { z } from 'zod';
import type { ChatRepository } from '../../domain/ports/chat.repository';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Library } from '../../domain/ports/library';
import type { Memories } from '../../domain/ports/memories';
import type { Pipelines } from '../../domain/ports/pipelines';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { Workers } from '../../domain/ports/workers';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { RunLogRepository } from '../../domain/ports/run-log.repository';
import { machineAgentsOf, placedItems, repoAgentsOf } from './library-places';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { JobNotFound, JobOver, TicketNotFound } from '../../domain/run.errors';
import type { GetInboxItem } from '../inbox/get-inbox-item.query';
import type { ListInbox } from '../inbox/list-inbox.query';
import type { GetTicket } from '../tickets/get-ticket.query';
import type { ListTickets } from '../tickets/list-tickets.query';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';
import {
    contextView,
    entryView,
    runLink,
    runOfStep,
    stepLabel,
    stepView,
    summaryOf,
    type SummaryTicket,
} from './chat-run-log';

/** What a read-only chat tool answers: plain JSON for Claude. */
export type ChatToolAnswer = Readonly<Record<string, unknown>>;

/** How many lines of a block run's log `get_ticket` shows. */
const LOG_TAIL_LINES = 30;
/** How many tickets `list_tickets` shows. */
const MAX_TICKETS = 100;

const Id = z.uuid();

/** The value with every text that looks like a credential masked. */
function masked<T>(value: T): T {
    return JSON.parse(maskCredentials(JSON.stringify(value))) as T;
}

const blockSummary = (block: Block) => ({
    id: block.id,
    kind: block.kind,
    name: block.name,
    description: block.description,
    version: block.version,
});

const ticketSummary = (ticket: TicketSummary) => ({
    id: ticket.id,
    key: ticket.key,
    projectId: ticket.projectId,
    number: ticket.number,
    title: ticket.title,
    kind: ticket.kind,
    status: ticket.status,
    waitingOn: ticket.waitingOn,
    currentBlock: ticket.currentNodeTitle,
    type: ticket.type,
    labels: ticket.labels,
    priority: ticket.priority,
    createdBy: ticket.createdByName,
    updatedAt: ticket.updatedAt,
});

/** A ticket's detail for Claude: its timeline with short log tails, without its map's layout. */
const ticketForChat = (ticket: TicketDetail) => ({
    ...ticketSummary(ticket),
    description: ticket.description,
    /** What its agents wrote for people (`update_ticket`), by section. */
    agentNotes: ticket.agentNotes.map(({ title, body, agentName, blockTitle, updatedAt }) => ({
        title,
        body,
        by: `${agentName} (${blockTitle})`,
        updatedAt,
    })),
    branch: ticket.branch,
    repos: ticket.repos,
    costUsd: ticket.costUsd,
    reason: ticket.reason,
    pipelineVersion: ticket.pipelineVersion,
    currentNodeId: ticket.currentNodeId,
    blocks: ticket.nodes,
    timeline: ticket.runs.map((run) => ({ ...run, logTail: run.logTail.slice(-LOG_TAIL_LINES) })),
    loops: ticket.loops,
    repoChanges: ticket.repoChanges,
    pullRequests: ticket.pullRequests,
    openInboxItemIds: ticket.openInboxItemIds,
    earlierRuns: ticket.earlierRuns.map(({ number, status, reason, startedAt, finishedAt }) => ({
        number,
        status,
        reason,
        startedAt,
        finishedAt,
    })),
});

const inboxForChat = (list: InboxList) => ({
    counts: list.counts,
    items: list.items.map((item) => ({
        id: item.id,
        type: item.type,
        state: item.state,
        ticketId: item.ticketId,
        ticketKey: item.ticketKey,
        ticketTitle: item.ticketTitle,
        projectId: item.projectId,
        block: item.nodeTitle,
        agentName: item.agentName,
        question: item.question,
        who: item.who,
        suggestions: item.suggestions,
        outputs: item.outputs.map(({ key, label }) => ({ key, label })),
        reason: item.reason,
        createdAt: item.createdAt,
    })),
    tasks: list.tasks.map(ticketSummary),
});

/**
 * The read-only Landed tools of a chat, for its worker: what the person who sent the message
 * may read of the workspace, through the run context's ports and queries. Only a running
 * `chat` job of the calling worker may ask (`JobNotFound`, `JobOver` otherwise). Nothing here
 * changes anything; ticket and Inbox answers have anything that looks like a credential
 * masked, and no answer carries a secret value or a worker token (Landed keeps neither).
 */
export class ChatReadModel {
    constructor(
        private readonly deps: {
            jobs: JobRepository;
            chats: ChatRepository;
            library: Library;
            projects: Projects;
            pipelines: Pipelines;
            repositories: Repositories;
            workers: Workers;
            tickets: TicketRepository;
            listTickets: ListTickets;
            getTicket: GetTicket;
            listInbox: ListInbox;
            getInboxItem: GetInboxItem;
            runLogs: RunLogRepository;
            memories?: Memories;
        },
    ) {}

    /** The repository and machine agents and skills, as the workers' scans listed them. */
    private async placed(asker: { userId: string; workspaceId: string }) {
        const [repositories, workers] = await Promise.all([
            this.deps.repositories.list(asker.workspaceId),
            this.deps.workers.list(asker.workspaceId),
        ]);
        return placedItems(this.deps.library, asker, repositories, workers);
    }

    /**
     * Every agent the person can reuse: Landed's (place `landed`, with `id`) and the agent files
     * of repositories (`repo:<key>`) and machines (`machine:<worker>`), each with `use`: how a
     * pipelineChange's agent block names it.
     */
    async listAgents(caller: Caller): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const [{ agents }, placed] = await Promise.all([
            this.deps.library.contentsOf(asker.userId, asker.workspaceId),
            this.placed(asker),
        ]);
        return {
            agents: [
                ...agents.map((agent) => ({
                    place: 'landed',
                    id: agent.id,
                    name: agent.name,
                    description: agent.description,
                    model: agent.model,
                    skills: agent.skills,
                    version: agent.version,
                    use: { landedId: agent.id },
                })),
                ...placed.agents.map((agent) => ({
                    place: agent.place,
                    name: agent.name,
                    description: agent.description,
                    model: agent.model,
                    skills: agent.skills,
                    path: agent.path,
                    use: agent.use,
                })),
            ],
        };
    }

    /**
     * One agent: a Landed agent by id, or (with `place` `repo:<key>` / `machine:<worker>`) an
     * agent file by name, its text as the last scan read it (`onThisWorker`: the worker that
     * runs this message has the file and may read it live).
     */
    async getAgent(caller: Caller, agentId: string, place?: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        if (place !== undefined && place !== '' && place !== 'landed') {
            const placed = await this.placed(asker);
            const found = placed.agents.find(
                (agent) => agent.place === place && agent.name === agentId,
            );
            if (found === undefined) {
                const same = placed.agents.filter((agent) => agent.name === agentId);
                return {
                    error: `There is no agent ${agentId} in ${place}.${same.length > 0 ? ` It is in: ${same.map((one) => one.place).join(', ')}.` : ''}`,
                };
            }
            return {
                agent: {
                    place: found.place,
                    name: found.name,
                    description: found.description,
                    model: found.model,
                    skills: found.skills,
                    tools: found.tools,
                    path: found.path,
                    use: found.use,
                    text: found.text,
                    scannedAt: found.scannedAt,
                    onThisWorker: found.workerId === caller.worker.workerId,
                },
            };
        }
        const { agents, skills } = await this.deps.library.contentsOf(
            asker.userId,
            asker.workspaceId,
        );
        const agent = agents.find(({ id }) => id === agentId);
        if (agent === undefined) {
            return {
                error: `There is no Landed agent ${agentId}. For an agent of a repository or a machine pass its name and place (from list_agents).`,
            };
        }
        const landedIds = new Set(
            agent.skills.flatMap((ref) => (ref.kind === 'landed' ? [ref.skillId] : [])),
        );
        return {
            agent: { ...agent, place: 'landed', use: { landedId: agent.id } },
            skills: skills
                .filter(({ id }) => landedIds.has(id))
                .map(({ id, name, description }) => ({ id, name, description })),
            repoSkills: agent.skills.flatMap((ref) =>
                ref.kind === 'repo' ? [{ folder: ref.folder, repositoryId: ref.repositoryId }] : [],
            ),
        };
    }

    /** Every skill: Landed's, and the skill folders of repositories and machines. */
    async listSkills(caller: Caller): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const [{ skills }, placed] = await Promise.all([
            this.deps.library.contentsOf(asker.userId, asker.workspaceId),
            this.placed(asker),
        ]);
        return {
            skills: [
                ...skills.map((skill) => ({
                    place: 'landed',
                    id: skill.id,
                    name: skill.name,
                    description: skill.description,
                    folderName: skill.folderName,
                    version: skill.version,
                })),
                ...placed.skills.map((skill) => ({
                    place: skill.place,
                    name: skill.name,
                    description: skill.description,
                    folderName: skill.folder,
                    path: skill.path,
                })),
            ],
        };
    }

    /** One skill: a Landed skill by id, or a repository's or machine's by folder and place. */
    async getSkill(caller: Caller, skillId: string, place?: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        if (place !== undefined && place !== '' && place !== 'landed') {
            const placed = await this.placed(asker);
            const found = placed.skills.find(
                (skill) =>
                    skill.place === place && (skill.folder === skillId || skill.name === skillId),
            );
            if (found === undefined) return { error: `There is no skill ${skillId} in ${place}.` };
            return {
                skill: {
                    place: found.place,
                    name: found.name,
                    folderName: found.folder,
                    description: found.description,
                    path: found.path,
                    files: found.files,
                    scannedAt: found.scannedAt,
                    onThisWorker: found.workerId === caller.worker.workerId,
                },
            };
        }
        const { skills } = await this.deps.library.contentsOf(asker.userId, asker.workspaceId);
        const skill = skills.find(({ id }) => id === skillId);
        return skill === undefined
            ? { error: `There is no Landed skill ${skillId}.` }
            : { skill: { ...skill, place: 'landed' } };
    }

    async listBlocks(caller: Caller, flows: boolean): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { blocks } = await this.deps.library.contentsOf(userId, workspaceId);
        const shown = blocks.filter(({ kind }) => (kind === 'subpipeline') === flows);
        return flows ? { flows: shown.map(blockSummary) } : { blocks: shown.map(blockSummary) };
    }

    async getBlock(caller: Caller, blockId: string, flow: boolean): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const { blocks } = await this.deps.library.contentsOf(userId, workspaceId);
        const block = blocks.find(
            ({ id, kind }) => id === blockId && (kind === 'subpipeline') === flow,
        );
        if (block === undefined)
            return { error: `There is no ${flow ? 'flow' : 'block'} ${blockId}.` };
        return flow ? { flow: block } : { block };
    }

    async listProjects(caller: Caller): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const projects = await this.deps.projects.list(userId, workspaceId);
        const withPipelines = [];
        for (const project of projects) {
            const list = await this.deps.pipelines.list(userId, workspaceId, project.id);
            withPipelines.push({
                ...projectSummary(project),
                pipelines: list.pipelines.map(({ id, name, isDefault }) => ({
                    id,
                    name,
                    isDefault,
                })),
            });
        }
        return { projects: withPipelines };
    }

    /** A project's pipelines (the default first) and the rules that pick one for a ticket. */
    async listPipelines(caller: Caller, project: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const found = await this.projectBy(asker, project);
        if (found === null) return { error: `There is no project ${project}.` };
        const list = await this.deps.pipelines.list(asker.userId, asker.workspaceId, found.id);
        return {
            project: { id: found.id, key: found.key, name: found.name },
            pipelines: list.pipelines.map((pipeline) => ({
                id: pipeline.id,
                name: pipeline.name,
                description: pipeline.description,
                isDefault: pipeline.isDefault,
                version: pipeline.version,
                blocks: pipeline.graph?.nodes.length ?? 1,
            })),
            pickRules: list.rules,
        };
    }

    /** One of a project's pipelines, by id or name; its default one when none is named. */
    async getPipeline(caller: Caller, project: string, pipeline?: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const found = await this.projectBy(asker, project);
        if (found === null) return { error: `There is no project ${project}.` };
        const pipelineId = await this.pipelineIdBy(asker, found.id, pipeline);
        if (pipelineId === undefined) {
            return { error: `Project ${found.key} has no pipeline ${pipeline ?? ''}.` };
        }
        const saved = await this.deps.pipelines.get(
            asker.userId,
            asker.workspaceId,
            found.id,
            pipelineId,
        );
        if (saved === null) return { error: `Project ${found.key} has no such pipeline.` };
        return {
            project: projectSummary(found),
            pipelineId: saved.id,
            pipeline: saved.name,
            version: saved.version,
            graph: saved.graph ?? emptyPipelineGraph(),
        };
    }

    /** The workspace's repositories: key, name, main branch, and the workers that have them. */
    async listRepositories(caller: Caller): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const [repositories, workers] = await Promise.all([
            this.deps.repositories.list(asker.workspaceId),
            this.deps.workers.list(asker.workspaceId),
        ]);
        const names = new Map(workers.map((worker) => [worker.id, worker]));
        return {
            repositories: repositories.map((repository) => ({
                id: repository.id,
                key: repository.key,
                name: repository.name,
                mainBranch: repository.mainBranch,
                workers: repository.locations.map(({ workerId }) => ({
                    id: workerId,
                    name: names.get(workerId)?.name ?? null,
                    online: names.get(workerId)?.online ?? false,
                })),
            })),
        };
    }

    /** The workspace's workers: whether each is online and lets Landed write in ~/.claude. */
    async listWorkers(caller: Caller): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const workers = await this.deps.workers.list(asker.workspaceId);
        return {
            workers: workers.map((worker) => ({
                id: worker.id,
                name: worker.name,
                online: worker.online,
                machineSkills: worker.showGlobalSkills,
            })),
        };
    }

    /**
     * Checks a suggestion that creates something or changes a pipeline against the workspace as
     * it is now: a pipeline change is applied to the pipeline's saved map, and an operation that
     * does not fit refuses it; a skill or an agent needs a place that exists. Other kinds pass.
     */
    async checkSuggestion(caller: Caller, body: unknown): Promise<ChatSuggestionCheck> {
        const asker = await this.asker(caller);
        const parsed = ChatSuggestionCheckInput.safeParse(body);
        if (!parsed.success) {
            return {
                ok: false,
                error: `The suggestion does not fit its kind: ${parsed.error.issues
                    .map((issue) => `${issue.path.join('.') || 'kind'}: ${issue.message}`)
                    .join('; ')}`,
            };
        }
        const { suggestion, refs } = parsed.data;
        const library = await this.deps.library.contentsOf(asker.userId, asker.workspaceId);
        switch (suggestion.kind) {
            case 'pipelineChange':
                return this.checkPipelineChange(asker, library, suggestion, refs);
            case 'createSkill':
            case 'createAgent': {
                let repositoryId: string | null = null;
                if (suggestion.place === 'repository') {
                    const repositories = await this.deps.repositories.list(asker.workspaceId);
                    const repository = repositories.find(({ key }) => key === suggestion.repoKey);
                    if (repository === undefined) {
                        return {
                            ok: false,
                            error:
                                suggestion.repoKey === null
                                    ? 'place repository needs repoKey (from list_repositories).'
                                    : `There is no repository ${suggestion.repoKey}. Repositories: ${repositories.map(({ key }) => key).join(', ') || 'none'}.`,
                        };
                    }
                    repositoryId = repository.id;
                }
                if (suggestion.place === 'machine' && suggestion.workerId !== null) {
                    const workers = await this.deps.workers.list(asker.workspaceId);
                    if (!workers.some(({ id }) => id === suggestion.workerId)) {
                        return {
                            ok: false,
                            error: `There is no worker ${suggestion.workerId}. Use an id from list_workers, or leave workerId out.`,
                        };
                    }
                }
                if (suggestion.kind === 'createSkill') {
                    if (!SkillFolderName.safeParse(suggestion.name).success) {
                        return {
                            ok: false,
                            error: 'A skill name is lower-case letters, digits and hyphens.',
                        };
                    }
                    if (
                        suggestion.place === 'landed' &&
                        library.skills.some(({ folderName }) => folderName === suggestion.name)
                    ) {
                        return {
                            ok: false,
                            error: `Landed already has a skill ${suggestion.name}: suggest skillBody to change it, or pick another name.`,
                        };
                    }
                } else {
                    const skillRefs = new Set(
                        refs.filter(({ kind }) => kind === 'skill').map(({ ref }) => ref),
                    );
                    const unknown = suggestion.skills.filter(
                        (skill) =>
                            !skillRefs.has(skill) &&
                            !library.skills.some(
                                ({ id, folderName, name }) =>
                                    id === skill || folderName === skill || name === skill,
                            ) &&
                            suggestion.place === 'landed',
                    );
                    if (unknown.length > 0) {
                        return {
                            ok: false,
                            error: `Landed has no skill ${unknown.join(', ')}: use a skill id or folder name from list_skills, or the ref of a createSkill suggestion made before this one.`,
                        };
                    }
                }
                return {
                    ok: true,
                    title: suggestion.name,
                    pipelineId: null,
                    pipelineName: null,
                    baseVersion: null,
                    repositoryId,
                    warnings: [],
                };
            }
            default:
                return {
                    ok: true,
                    title: '',
                    pipelineId: null,
                    pipelineName: null,
                    baseVersion: null,
                    repositoryId: null,
                    warnings: [],
                };
        }
    }

    private async checkPipelineChange(
        asker: { userId: string; workspaceId: string },
        library: TicketLibrary,
        suggestion: Extract<ChatSuggestionCheckInput['suggestion'], { kind: 'pipelineChange' }>,
        refs: readonly { ref: string; kind: string; name: string }[],
    ): Promise<ChatSuggestionCheck> {
        const project = await this.projectBy(asker, suggestion.projectId);
        if (project === null) {
            return { ok: false, error: `There is no project ${suggestion.projectId}.` };
        }
        const pipeline = await this.deps.pipelines.get(
            asker.userId,
            asker.workspaceId,
            project.id,
            suggestion.pipelineId ?? null,
        );
        if (pipeline === null) {
            return {
                ok: false,
                error: `Project ${project.key} has no pipeline ${suggestion.pipelineId ?? ''}; use an id from list_pipelines.`,
            };
        }
        const repositories = await this.deps.repositories.list(asker.workspaceId);
        const placed = await this.placed(asker);
        const catalog = {
            ...catalogOfLibrary(library),
            repositoryKeys: new Set(repositories.map(({ key }) => key)),
            agentNames: new Map(library.agents.map(({ id, name }) => [id, name])),
            refs: new Map(
                refs
                    .filter(({ kind }) => kind === 'agent')
                    .map(({ ref, name }) => [ref, { name, id: null }]),
            ),
            repoAgents: repoAgentsOf(placed.agents),
            machineAgents: machineAgentsOf(placed.agents),
        };
        const graph = pipeline.graph ?? emptyPipelineGraph();
        const result = applyPipelineChange(graph, suggestion.ops, catalog);
        if (result.errors.length > 0) {
            return {
                ok: false,
                error: `The change does not fit ${pipeline.name} (version ${pipeline.version}); read it again with get_pipeline. ${result.errors
                    .map(({ index, message }) => `Operation ${index + 1}: ${message}`)
                    .join(' ')}`,
            };
        }
        const waiting = new Set(Object.keys(result.pending));
        const titleOf = (id: string | undefined) => {
            const node = result.graph.nodes.find((one) => one.id === id);
            return node === undefined ? (id ?? '') : (nodeTitle(node) ?? node.kind);
        };
        const warnings = pipelineProblems(result.graph, catalog)
            .filter(
                (problem) =>
                    !(problem.code === 'agentMissing' && waiting.has(problem.nodeId ?? '')),
            )
            .map(
                (problem) =>
                    `${problem.code}${problem.nodeId ? ` at ${titleOf(problem.nodeId)}` : ''}${problem.output ? ` (output ${problem.output})` : ''}${problem.ref ? ` (${problem.ref})` : ''}`,
            );
        return {
            ok: true,
            title: `${pipeline.name} · ${suggestion.summary}`,
            pipelineId: pipeline.id,
            pipelineName: pipeline.name,
            baseVersion: pipeline.version,
            repositoryId: null,
            warnings,
        };
    }

    async listTickets(caller: Caller, query: ChatTicketsQuery): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const filter = ChatTicketsQuery.parse(query);
        const status = TicketStatus.safeParse(filter.status);
        let projects: readonly RunProject[];
        if (filter.project === undefined || filter.project === '') {
            projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
        } else {
            const found = await this.projectBy(asker, filter.project);
            if (found === null) return { error: `There is no project ${filter.project}.` };
            projects = [found];
        }
        const tickets: TicketSummary[] = [];
        for (const project of projects) {
            const list = await this.deps.listTickets.execute({
                ...asker,
                projectId: project.id,
                filter: status.success ? { status: status.data } : {},
            });
            tickets.push(...list.tickets);
        }
        tickets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return masked({
            tickets: tickets.slice(0, MAX_TICKETS).map(ticketSummary),
            more: Math.max(0, tickets.length - MAX_TICKETS),
        });
    }

    /** A ticket by its id or its key (`WEB-12`), with its timeline and log tails. */
    async getTicket(caller: Caller, ticket: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        let where: { projectId: string; number: string } | null = null;
        if (Id.safeParse(ticket).success) {
            const found = await this.deps.tickets.get(asker.workspaceId, ticket);
            if (found !== null)
                where = { projectId: found.projectId, number: String(found.number) };
        } else {
            const match = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(ticket.trim());
            if (match !== null) {
                const projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
                const project = projects.find(
                    ({ key }) => key.toUpperCase() === (match[1] ?? '').toUpperCase(),
                );
                if (project !== undefined)
                    where = { projectId: project.id, number: match[2] ?? '' };
            }
        }
        if (where === null) return { error: `There is no ticket ${ticket}.` };
        try {
            const detail = await this.deps.getTicket.execute({ ...asker, ...where });
            return masked({ ticket: ticketForChat(detail) });
        } catch (error) {
            if (error instanceof TicketNotFound) return { error: `There is no ticket ${ticket}.` };
            throw error;
        }
    }

    /**
     * A page of a ticket's run log (`get_run_log`): of one step or all, one kind of entry or
     * what went wrong, holding some words; long texts cut (read one whole with its entry id).
     * Masked like ticket answers. With it, the ticket's steps, so Claude can name them.
     */
    async getRunLog(
        caller: Caller,
        ticket: string,
        query: ChatRunLogQuery,
    ): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const filter = ChatRunLogQuery.parse(query);
        const found = await this.ticketFor(asker, ticket);
        if (found === null) return { error: `There is no ticket ${ticket}.` };
        const place = { projectId: found.projectId, number: found.number };
        const runs = found.run.runs;
        let runIds: string[] | undefined;
        if (filter.step !== undefined && filter.step !== '') {
            const run = runOfStep(runs, filter.step);
            if (run === null) {
                return {
                    error: `Ticket ${found.key} has no step ${filter.step}. Steps: ${runs.map(stepLabel).join(', ') || 'none'}.`,
                };
            }
            runIds = [run.id];
        }
        const page = await this.deps.runLogs.search(
            found.id,
            {
                ...(runIds === undefined ? {} : { runIds }),
                ...(filter.filter === undefined ? {} : { filter: filter.filter }),
                ...(filter.query === undefined ? {} : { query: filter.query }),
            },
            filter.after ?? 0,
            filter.limit ?? CHAT_RUN_LOG_PAGE,
        );
        const stepOf = new Map(runs.map((run) => [run.id, stepLabel(run)]));
        return masked({
            ticket: {
                key: found.key,
                title: found.title,
                status: found.run.status,
                reason: found.run.reason,
                link: `/projects/${found.projectId}/tickets/${found.number}?tab=run`,
            },
            steps: runs
                .filter(({ kind }) => kind !== 'start' && kind !== 'done')
                .map((run) => stepView(run, place)),
            filter: filter.filter ?? null,
            query: filter.query ?? null,
            entries: page.items.map((item) => entryView(item, stepOf, place)),
            matching: page.total,
            cursor: page.lastId ?? filter.after ?? 0,
            more: page.more,
            note: page.more
                ? 'More entries follow: call again with after = cursor. Texts are cut; read one entry whole with get_run_log_entry.'
                : 'Texts are cut; read one entry whole with get_run_log_entry.',
        });
    }

    /** One entry of a ticket's run log, whole (as stored, up to 64 KB of text), masked. */
    async getRunLogEntry(caller: Caller, ticket: string, entryId: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const found = await this.ticketFor(asker, ticket);
        if (found === null) return { error: `There is no ticket ${ticket}.` };
        const id = Number(entryId);
        const item =
            Number.isSafeInteger(id) && id > 0 ? await this.deps.runLogs.entry(found.id, id) : null;
        if (item === null) return { error: `Ticket ${found.key} has no log entry ${entryId}.` };
        const run = found.run.runs.find(({ id: runId }) => runId === item.runId);
        const place = { projectId: found.projectId, number: found.number };
        return masked({
            ticket: found.key,
            id: item.id,
            step: run === undefined ? null : stepLabel(run),
            runId: item.runId,
            entry: item.entry,
            link: runLink(place, item.runId, item.id),
        });
    }

    /**
     * What a step started with (`get_step_context`): its job's inputs (a secret only by name,
     * never its value), the secrets it read by name and its agent's prompt, a part at a time.
     */
    async getStepContext(
        caller: Caller,
        ticket: string,
        step: string,
        promptOffset: number,
    ): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const found = await this.ticketFor(asker, ticket);
        if (found === null) return { error: `There is no ticket ${ticket}.` };
        const run = runOfStep(found.run.runs, step);
        if (run === null) {
            return {
                error: `Ticket ${found.key} has no step ${step}. Steps: ${found.run.runs.map(stepLabel).join(', ') || 'none'}.`,
            };
        }
        const place = { projectId: found.projectId, number: found.number };
        const about = { ticket: found.key, step: stepView(run, place), notes: run.notes };
        if (run.jobId === null) {
            return masked({ ...about, context: null, why: 'This step ran no job on a worker.' });
        }
        const job = await this.deps.runLogs.job(found.id, run.jobId);
        if (job === null || job.context === null) {
            return masked({ ...about, context: null, why: 'The worker did not report it.' });
        }
        return masked({
            ...about,
            context: contextView(job.context, promptOffset, CHAT_STEP_PROMPT_LENGTH),
            log: { entries: job.entries, bytes: job.bytes, cut: job.cut },
        });
    }

    /**
     * How the blocks ran lately (`summarize_runs`): over the tickets of one project (or of every
     * project the person sees), of one pipeline, updated since a time (30 days by default).
     */
    async summarizeRuns(caller: Caller, query: ChatRunSummaryQuery): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const filter = ChatRunSummaryQuery.parse(query);
        let projects: readonly RunProject[];
        if (filter.project === undefined || filter.project === '') {
            projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
        } else {
            const found = await this.projectBy(asker, filter.project);
            if (found === null) return { error: `There is no project ${filter.project}.` };
            projects = [found];
        }
        let pipelineId: string | null = null;
        if (filter.pipeline !== undefined && filter.pipeline !== '') {
            if (projects.length !== 1) return { error: 'A pipeline needs its project.' };
            const project = projects[0] as RunProject;
            const id = await this.pipelineIdBy(asker, project.id, filter.pipeline);
            if (id === undefined || id === null) {
                return { error: `Project ${project.key} has no pipeline ${filter.pipeline}.` };
            }
            pipelineId = id;
        }
        const since =
            filter.since !== undefined && !Number.isNaN(Date.parse(filter.since))
                ? new Date(filter.since)
                : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const tickets: Ticket[] = [];
        for (const project of projects) {
            const list = await this.deps.tickets.listByProject(asker.workspaceId, project.id, {});
            tickets.push(
                ...list.filter(
                    (one) =>
                        one.kind !== 'child' &&
                        !one.isDraft &&
                        one.updatedAt >= since &&
                        (pipelineId === null || one.pipelineId === pipelineId),
                ),
            );
        }
        tickets.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
        const read = tickets.slice(0, MAX_CHAT_SUMMARY_TICKETS);
        const shown: SummaryTicket[] = read.map((one) => ({
            key: one.key,
            status: one.run.status,
            reason: one.run.reason,
            pipelineName: one.pipelineName,
            runs: one.run.runs,
            earlierRuns: one.earlierRuns,
        }));
        return masked({
            since: since.toISOString(),
            projects: projects.map(({ key }) => key),
            pipeline: filter.pipeline ?? null,
            ...summaryOf(shown),
            ticketsLeftOut: tickets.length - read.length,
        });
    }

    /** A ticket by its id or key, of a project the person sees; null when there is none. */
    private async ticketFor(
        asker: { userId: string; workspaceId: string },
        ticket: string,
    ): Promise<Ticket | null> {
        const projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
        const wanted = ticket.trim();
        let found: Ticket | null = null;
        if (Id.safeParse(wanted).success) {
            found = await this.deps.tickets.get(asker.workspaceId, wanted);
        } else {
            const match = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(wanted);
            const project = projects.find(
                ({ key }) => key.toUpperCase() === (match?.[1] ?? '').toUpperCase(),
            );
            const number = Number(match?.[2]);
            if (project !== undefined && Number.isSafeInteger(number) && number > 0) {
                found = await this.deps.tickets.getByNumber(asker.workspaceId, project.id, number);
            }
        }
        if (found === null || found.kind === 'child') return null;
        return projects.some(({ id }) => id === found.projectId) ? found : null;
    }

    /** The workspace's memories: name, description, scope, status and usage, no text. */
    async listMemories(caller: Caller): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const memories = (await this.deps.memories?.list(userId, workspaceId)) ?? [];
        return {
            memories: memories.map((memory) => ({
                id: memory.id,
                name: memory.name,
                description: memory.description,
                scope: memory.scope,
                status: memory.status,
                source: memory.source,
                usedByTickets: memory.usage.tickets,
                lastUsedAt: memory.usage.lastUsedAt,
                updatedAt: memory.updatedAt,
            })),
        };
    }

    /** One memory with its text, by id or name; masked like ticket answers. */
    async getMemory(caller: Caller, idOrName: string): Promise<ChatToolAnswer> {
        const { userId, workspaceId } = await this.asker(caller);
        const memories = (await this.deps.memories?.list(userId, workspaceId)) ?? [];
        const wanted = idOrName.trim();
        const memory =
            memories.find(({ id }) => id === wanted) ??
            memories.find(({ name }) => name === wanted.toLowerCase());
        if (memory === undefined) return { error: `There is no memory ${idOrName}.` };
        return masked({ memory });
    }

    async listInbox(caller: Caller): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        const list = await this.deps.listInbox.execute({ ...asker, type: undefined });
        return masked(inboxForChat(list));
    }

    /** One Inbox item, for the context of a message sent from it. */
    async getInboxItem(caller: Caller, itemId: string): Promise<ChatToolAnswer> {
        const asker = await this.asker(caller);
        if (!Id.safeParse(itemId).success) return { error: `There is no Inbox item ${itemId}.` };
        const item = await this.deps.getInboxItem.execute({ ...asker, itemId });
        return masked({ item });
    }

    /** A pipeline of the project by id or name (case aside); null for its default one. */
    private async pipelineIdBy(
        asker: { userId: string; workspaceId: string },
        projectId: string,
        wanted: string | undefined,
    ): Promise<string | null | undefined> {
        if (wanted === undefined || wanted.trim() === '') return null;
        const list = await this.deps.pipelines.list(asker.userId, asker.workspaceId, projectId);
        const name = wanted.trim().toLowerCase();
        return list.pipelines.find(
            (pipeline) => pipeline.id === wanted.trim() || pipeline.name.toLowerCase() === name,
        )?.id;
    }

    /** The project with this id or key, as the person sees it; null when there is none. */
    private async projectBy(
        asker: { userId: string; workspaceId: string },
        idOrKey: string,
    ): Promise<RunProject | null> {
        const projects = await this.deps.projects.list(asker.userId, asker.workspaceId);
        const wanted = idOrKey.trim();
        return (
            projects.find(
                ({ id, key }) => id === wanted || key.toUpperCase() === wanted.toUpperCase(),
            ) ?? null
        );
    }

    /**
     * The person a running chat job of the calling worker asks for: its conversation's. Any
     * other job is `JobNotFound`; one that is over, `JobOver`.
     */
    async askerOf(caller: Caller): Promise<{ userId: string; workspaceId: string }> {
        return this.asker(caller);
    }

    private async asker(caller: Caller): Promise<{ userId: string; workspaceId: string }> {
        const job = await jobOfWorker(this.deps.jobs, caller.worker, caller.jobId);
        const chat = job.payload.chat;
        if (job.payload.kind !== JobKind.enum.chat || chat === null) throw new JobNotFound();
        if (job.over) throw new JobOver();
        const conversation = await this.deps.chats.getConversation(chat.conversationId);
        if (conversation === null || conversation.workspaceId !== job.workspaceId) {
            throw new JobOver();
        }
        return { userId: conversation.userId, workspaceId: conversation.workspaceId };
    }
}

/** Who calls a chat tool: the worker, for one of its jobs. */
export interface Caller {
    readonly worker: CallingWorker;
    readonly jobId: string;
}

const projectSummary = (project: RunProject) => ({
    id: project.id,
    key: project.key,
    name: project.name,
    description: project.description,
    defaultRepositories: project.defaultRepos,
    ticketTypes: project.ticketTypes,
});
