import type { Clock, IdGenerator } from '@landed/kernel';
import {
    AnswerAgentChatInput,
    blockToolNames,
    CHAT_PREVIEW_LENGTH,
    chatMcpServersOf,
    filteredToolNames,
    isReadOnlyMcpFilter,
    DEFAULT_AGENT_CHAT_TURNS,
    GENERAL_CHAT_AGENT,
    JobKind,
    MAX_CHAT_MESSAGES,
    AgentMemoriesMode,
    SaveAgentChatMemoryInput,
    SendAgentChatMessageInput,
    StartAgentChatInput,
    UpdateAgentChatInput,
    type Agent,
    type AgentChat,
    type AgentChatList,
    type AgentChatSummary,
    type AgentJobSpec,
    type AgentMcpServer,
    type ChatToolServer,
    type SavedAgentChatMemory,
    type Block,
    type JobProject,
    type JobRepository as JobRepositorySpec,
    type TicketLibrary,
    type WorkerJob,
} from '@landed/contracts';
import { z } from 'zod';
import { ChatConversation, ChatKind, ChatMessage } from '../../domain/chat/chat.aggregate';
import { Job } from '../../domain/job/job.aggregate';
import type { ChatRepository } from '../../domain/ports/chat.repository';
import type { Library } from '../../domain/ports/library';
import type { Memories } from '../../domain/ports/memories';
import type { People } from '../../domain/ports/people';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { Repositories, RunRepository } from '../../domain/ports/repositories';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import type { Workers } from '../../domain/ports/workers';
import {
    ChatAgentNotFound,
    ChatBusy,
    ChatConversationNotFound,
    ChatMcpServerNeedsAdmin,
    ChatMcpServerNotEnabled,
    ChatMcpServerUnknown,
    ChatMemoryNameTaken,
    ChatNotWaiting,
    ChatSpendLimitReached,
    ChatTooLong,
    NoWorkerOnline,
    RepositoryNotOnWorker,
    WorkerOffline,
} from '../../domain/run.errors';
import { memberOf } from '../access/run-access';
import { agentInstructionsOf, agentMcpServersOf, agentSkillsOf } from '../engine/job-payload';
import { chatMessageViewOf } from './chat.use-cases';
import { recordPartialUsage } from '../usage/record-usage';

const Id = z.uuid();

/** The branch a chat job names: it works on none (no ticket worktree is made for it). */
const CHAT_BRANCH = 'landed/chat';
/** The ticket key a chat job's prompt and log show. */
const CHAT_KEY = 'CHAT';
/** Below this much spend left, a chat takes no new message. */
const MIN_SPEND_LEFT_USD = 0.05;

/**
 * Commands an agent never runs in a chat, whatever its settings allow: a chat makes no branch,
 * no commit, no push and no pull request.
 */
const NOT_IN_CHAT =
    /^(git\s+(push|commit|branch|checkout|switch|tag|reset|rebase|merge|remote)\b|gh\b)/;

type Member = { userId: string; workspaceId: string };

/** One cut line of a message, for the list's preview. */
function previewOf(text: string): string {
    const line = text.replace(/\s+/g, ' ').trim();
    return line.length > CHAT_PREVIEW_LENGTH ? `${line.slice(0, CHAT_PREVIEW_LENGTH - 1)}…` : line;
}

export function agentChatSummaryOf(
    conversation: ChatConversation,
    last: ChatMessage | undefined,
): AgentChatSummary {
    const chat = conversation.agentChat;
    return {
        id: conversation.id,
        title: conversation.title,
        agent: chat?.agent ?? { id: null, name: GENERAL_CHAT_AGENT.name, model: 'sonnet' },
        projectId: chat?.projectId ?? null,
        workerId: conversation.workerId,
        status: conversation.statusOf(last),
        ticket: chat?.ticket ?? null,
        costUsd: conversation.costUsd,
        spendLimitUsd: chat?.spendLimitUsd ?? 0,
        lastMessage:
            last === undefined
                ? null
                : {
                      role: last.role,
                      text: previewOf(
                          last.question !== null && last.question.answer === null
                              ? last.question.text
                              : last.text || (last.error ?? ''),
                      ),
                  },
        createdAt: conversation.createdAt.toISOString(),
        updatedAt: conversation.updatedAt.toISOString(),
    };
}

export const agentChatViewOf = (
    conversation: ChatConversation,
    messages: readonly ChatMessage[],
): AgentChat => ({
    ...agentChatSummaryOf(conversation, messages.at(-1)),
    memoryIds: [...(conversation.agentChat?.memoryIds ?? [])],
    editCode: conversation.agentChat?.editCode ?? false,
    freshSession: conversation.agentChat?.freshSession ?? false,
    mcpServers: (conversation.agentChat?.mcpServers ?? []).map((one) => ({
        ...one,
        tools: [...one.tools],
    })),
    messages: messages.map(chatMessageViewOf),
});

/** The earlier messages, cut short, for a new session when the last cannot be resumed. */
function summaryOf(messages: readonly ChatMessage[]) {
    return messages
        .filter((message) => message.text.trim() !== '')
        .slice(-12)
        .map((message) => ({
            role: message.role,
            text: message.text.length > 1_200 ? `${message.text.slice(0, 1_199)}…` : message.text,
        }));
}

/** The MCP servers a chat's agent may use, as its prompt lists them. */
function toolServersOf(
    servers: readonly AgentMcpServer[],
    ofChat: readonly AgentMcpServer[],
    contents: TicketLibrary,
): ChatToolServer[] {
    return servers.flatMap((attached) => {
        const library = contents.mcpServers.find(({ id }) => id === attached.serverId);
        const server =
            library ?? contents.workerMcpServers.find(({ id }) => id === attached.serverId);
        if (server === undefined) return [];
        const tools = filteredToolNames(attached, server.tools?.map(({ name }) => name) ?? null);
        if (tools !== null && tools.length === 0) return [];
        return [
            {
                name: server.name,
                description: (library?.description ?? '').slice(0, 2_000),
                fromChat: ofChat.some(({ serverId }) => serverId === attached.serverId),
                tools,
            },
        ];
    });
}

/**
 * Chats with an agent (the Chats page) for any member: their own chats only (another
 * person's is `ChatConversationNotFound`). Each message is one `chat` job on the chat's worker
 * that carries the agent as a pipeline step gets it, with the memory tools; the first starts a
 * session and the next ones resume it. A message past the chat's spend limit is refused with
 * `ChatSpendLimitReached`; the job's own spend limit is what is left of it. When the agent asks
 * its person, the chat waits; the answer goes to the job (`answer`), never through the Inbox.
 */
export class AgentChatUseCases {
    constructor(
        private readonly deps: {
            transaction: RunTransaction;
            chats: ChatRepository;
            people: People;
            workers: Workers;
            projects: Projects;
            repositories: Repositories;
            library: Library;
            memories: Memories;
            clock: Clock;
            ids: IdGenerator;
        },
    ) {}

    async list(input: Member): Promise<AgentChatList> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const conversations = await this.deps.chats.listConversations(
            input.workspaceId,
            input.userId,
            ChatKind.Agent,
        );
        const last = await this.deps.chats.lastMessages(conversations.map(({ id }) => id));
        const chats = conversations.map((one) => agentChatSummaryOf(one, last.get(one.id)));
        return { chats, waiting: chats.filter(({ status }) => status === 'waiting').length };
    }

    async get(input: Member & { chatId: string }): Promise<AgentChat> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const conversation = await this.own(this.deps.chats, input);
        return agentChatViewOf(conversation, await this.deps.chats.listMessages(conversation.id));
    }

    /** A new chat with its first message, on the worker given or one picked. */
    async start(input: Member & { request: StartAgentChatInput }): Promise<AgentChat> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const request = StartAgentChatInput.parse(input.request);
        const contents = await this.deps.library.contentsOf(input.userId, input.workspaceId);
        const agent = this.agentOf(contents, request.agentId);
        await this.assertMayAttach(input, contents, request.mcpServers, []);
        const project =
            request.projectId === null
                ? null
                : await this.deps.projects.get(input.userId, input.workspaceId, request.projectId);
        const repositories = await this.deps.repositories.list(input.workspaceId);
        const workerId =
            request.workerId ?? (await this.pickWorker(input.workspaceId, project, repositories));
        if (
            request.workerId !== null &&
            !(await this.deps.workers.isOnline(input.userId, input.workspaceId, request.workerId))
        ) {
            throw new WorkerOffline();
        }
        const id = this.deps.ids.next();
        const conversation = ChatConversation.startWithAgent({
            id,
            workspaceId: input.workspaceId,
            userId: input.userId,
            firstMessage: request.text,
            workerId,
            agentChat: {
                agent: { id: request.agentId, name: agent.name, model: agent.model },
                projectId: project?.id ?? null,
                spendLimitUsd: request.spendLimitUsd,
                memoryIds: [...new Set(request.memoryIds)],
                mcpServers: request.mcpServers,
                editCode: project !== null && this.worksInScratch(agent),
            },
            now: this.deps.clock.now(),
        });
        // Fails before anything is stored when the worker lacks a repository's folder.
        const jobProject =
            project === null ? null : this.jobProjectOf(project, repositories, workerId);
        return this.deps.transaction.runLocked(`ticket:${id}`, async (scope) => {
            await scope.chats.addConversation(conversation);
            const messages = await this.queue(scope, conversation, [], {
                text: request.text,
                agent,
                contents,
                project: jobProject,
            });
            return agentChatViewOf(conversation, messages);
        });
    }

    /** The next message of a chat; refused while one runs or past its spend limit. */
    async send(
        input: Member & { chatId: string; request: SendAgentChatMessageInput },
    ): Promise<AgentChat> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const request = SendAgentChatMessageInput.parse(input.request);
        const found = await this.own(this.deps.chats, input);
        const chat = found.agentChat;
        if (chat === null) throw new ChatConversationNotFound();
        const contents = await this.deps.library.contentsOf(input.userId, input.workspaceId);
        const agent = this.agentOf(contents, chat.agent.id);
        if (!(await this.deps.workers.isOnline(input.userId, input.workspaceId, found.workerId))) {
            throw new WorkerOffline();
        }
        const project =
            chat.projectId === null
                ? null
                : this.jobProjectOf(
                      await this.deps.projects.get(input.userId, input.workspaceId, chat.projectId),
                      await this.deps.repositories.list(input.workspaceId),
                      found.workerId,
                  );
        return this.deps.transaction.runLocked(`ticket:${found.id}`, async (scope) => {
            const conversation = await this.own(scope.chats, input);
            const earlier = await scope.chats.listMessages(conversation.id);
            if (earlier.some((message) => !message.over)) throw new ChatBusy();
            if (earlier.length + 2 > MAX_CHAT_MESSAGES) throw new ChatTooLong();
            const messages = await this.queue(scope, conversation, earlier, {
                text: request.text,
                agent,
                contents,
                project,
            });
            return agentChatViewOf(conversation, messages);
        });
    }

    /** The person answers the question the agent waits on; the job goes on with it. */
    async answer(
        input: Member & { chatId: string; request: AnswerAgentChatInput },
    ): Promise<AgentChat> {
        const member = await memberOf(
            this.deps.people,
            input,
            () => new ChatConversationNotFound(),
        );
        const request = AnswerAgentChatInput.parse(input.request);
        this.assertId(input.chatId);
        return this.deps.transaction.runLocked(`ticket:${input.chatId}`, async (scope) => {
            const conversation = await this.own(scope.chats, input);
            const messages = await scope.chats.listMessages(conversation.id);
            const waiting = messages.at(-1);
            if (waiting === undefined || !waiting.waitsFor(request.questionId)) {
                throw new ChatNotWaiting();
            }
            const job = waiting.jobId === null ? null : await scope.jobs.get(waiting.jobId);
            if (job === null || job.over || job.question?.id !== request.questionId) {
                throw new ChatNotWaiting();
            }
            const now = this.deps.clock.now();
            job.deliverAnswer(
                {
                    questionId: request.questionId,
                    text: request.text,
                    answeredBy: member.name,
                    answeredAt: now.toISOString(),
                    agentUpdate: null,
                },
                now,
            );
            await scope.jobs.save(job);
            waiting.answerQuestion(request.text, now);
            await scope.chats.saveMessage(waiting);
            conversation.touch(conversation.workerId, now);
            await scope.chats.saveConversation(conversation);
            return agentChatViewOf(conversation, messages);
        });
    }

    /** Stops the answer that is not over (its job is cancelled). */
    async stop(input: Member & { chatId: string }): Promise<AgentChat> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        this.assertId(input.chatId);
        return this.deps.transaction.runLocked(`ticket:${input.chatId}`, async (scope) => {
            const conversation = await this.own(scope.chats, input);
            const messages = await scope.chats.listMessages(conversation.id);
            await this.stopRunning(scope, messages);
            return agentChatViewOf(conversation, messages);
        });
    }

    /** A new title, other pinned memories, other MCP servers, or a new spend limit. */
    async update(
        input: Member & { chatId: string; request: UpdateAgentChatInput },
    ): Promise<AgentChat> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const request = UpdateAgentChatInput.parse(input.request);
        this.assertId(input.chatId);
        if (
            request.workerId !== undefined &&
            !(await this.deps.workers.isOnline(input.userId, input.workspaceId, request.workerId))
        ) {
            throw new WorkerOffline();
        }
        const contents =
            request.mcpServers === undefined
                ? null
                : await this.deps.library.contentsOf(input.userId, input.workspaceId);
        return this.deps.transaction.runLocked(`ticket:${input.chatId}`, async (scope) => {
            const conversation = await this.own(scope.chats, input);
            const now = this.deps.clock.now();
            if (request.mcpServers !== undefined && contents !== null) {
                await this.assertMayAttach(
                    input,
                    contents,
                    request.mcpServers,
                    conversation.agentChat?.mcpServers ?? [],
                );
            }
            if (request.title !== undefined) conversation.rename(request.title, now);
            if (request.workerId !== undefined) {
                const messages = await scope.chats.listMessages(conversation.id);
                if (messages.some((message) => !message.over)) throw new ChatBusy();
                const projectId = conversation.agentChat?.projectId ?? null;
                // The new worker needs a folder of every repository the chat reads.
                if (projectId !== null) {
                    this.jobProjectOf(
                        await this.deps.projects.get(input.userId, input.workspaceId, projectId),
                        await this.deps.repositories.list(input.workspaceId),
                        request.workerId,
                    );
                }
                conversation.moveTo(request.workerId, now);
            }
            conversation.changeAgentChat(
                {
                    ...(request.memoryIds === undefined
                        ? {}
                        : { memoryIds: [...new Set(request.memoryIds)] }),
                    ...(request.mcpServers === undefined ? {} : { mcpServers: request.mcpServers }),
                    ...(request.spendLimitUsd === undefined
                        ? {}
                        : { spendLimitUsd: request.spendLimitUsd }),
                },
                now,
            );
            await scope.chats.saveConversation(conversation);
            return agentChatViewOf(conversation, await scope.chats.listMessages(conversation.id));
        });
    }

    /** Deletes one of the person's chats, stopping its answer if one runs. */
    async remove(input: Member & { chatId: string }): Promise<void> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        this.assertId(input.chatId);
        await this.deps.transaction.runLocked(`ticket:${input.chatId}`, async (scope) => {
            const conversation = await this.own(scope.chats, input);
            await this.stopRunning(scope, await scope.chats.listMessages(conversation.id));
            await scope.chats.deleteConversation(conversation.id);
        });
    }

    /**
     * "Save as memory" from one of the chat's answers: approved when an Owner or an Admin
     * saves it, or in a project that saves agents' memories directly; a draft otherwise. A
     * chat without a project saves to the workspace.
     */
    async saveMemory(
        input: Member & { chatId: string; request: SaveAgentChatMemoryInput },
    ): Promise<SavedAgentChatMemory> {
        await memberOf(this.deps.people, input, () => new ChatConversationNotFound());
        const request = SaveAgentChatMemoryInput.parse(input.request);
        const conversation = await this.own(this.deps.chats, input);
        const chat = conversation.agentChat;
        const projectId = request.scope === 'project' ? (chat?.projectId ?? null) : null;
        const project =
            projectId === null
                ? null
                : await this.deps.projects.get(input.userId, input.workspaceId, projectId);
        const approved =
            (await this.deps.people.isOwnerOrAdmin(input.userId, input.workspaceId)) ||
            project?.agentMemories === AgentMemoriesMode.enum.saveDirectly;
        const saved = await this.deps.memories.save(
            { workspaceId: input.workspaceId, projectId, repoKeys: [] },
            {
                name: request.name,
                description: request.description,
                body: request.body,
                scope: projectId === null ? 'workspace' : 'project',
            },
            {
                agentName: chat?.agent.name ?? GENERAL_CHAT_AGENT.name,
                nodeTitle: 'Chat',
                ticketId: null,
                ticketKey: null,
                run: 1,
            },
            approved,
        );
        if ('error' in saved) throw new ChatMemoryNameTaken(saved.error);
        return { id: saved.memory.id, name: saved.memory.entry.name, status: saved.status };
    }

    /**
     * Throws unless the person may attach these MCP servers to their chat: each one the
     * workspace has (`ChatMcpServerUnknown`), a server from workers enabled for agents
     * (`ChatMcpServerNotEnabled`), and — for anyone but an Owner or an Admin — read-only tools
     * only (`ChatMcpServerNeedsAdmin`), as only they attach servers to agents. A server the chat
     * had already with the same filter may stay as it is.
     */
    private async assertMayAttach(
        member: Member,
        contents: TicketLibrary,
        servers: readonly AgentMcpServer[],
        before: readonly AgentMcpServer[],
    ): Promise<void> {
        if (servers.length === 0) return;
        let admin: boolean | null = null;
        for (const attached of servers) {
            const library = contents.mcpServers.find(({ id }) => id === attached.serverId);
            const worker = contents.workerMcpServers.find(({ id }) => id === attached.serverId);
            const server = library ?? worker;
            if (server === undefined) throw new ChatMcpServerUnknown();
            const kept = before.some(
                (one) =>
                    one.serverId === attached.serverId &&
                    one.mode === attached.mode &&
                    one.tools.length === attached.tools.length &&
                    one.tools.every((tool) => attached.tools.includes(tool)),
            );
            if (kept) continue;
            if (library === undefined && worker !== undefined && !worker.enabled) {
                throw new ChatMcpServerNotEnabled(worker.name);
            }
            if (isReadOnlyMcpFilter(attached, server)) continue;
            admin ??= await this.deps.people.isOwnerOrAdmin(member.userId, member.workspaceId);
            if (!admin) throw new ChatMcpServerNeedsAdmin(server.name);
        }
    }

    /** The chat's agent: a library agent, or General; `ChatAgentNotFound` when it was deleted. */
    private agentOf(contents: TicketLibrary, agentId: string | null): Agent {
        if (agentId === null) {
            const stamp = new Date(0).toISOString();
            return {
                ...GENERAL_CHAT_AGENT,
                id: '00000000-0000-4000-8000-000000000000',
                template: null,
                version: 1,
                createdAt: stamp,
                updatedAt: stamp,
                commandsAllowedBy: null,
                commandsAllowedAt: null,
            };
        }
        const agent = contents.agents.find(({ id }) => id === agentId);
        if (agent === undefined) throw new ChatAgentNotFound();
        return agent;
    }

    /**
     * Whether the agent works in the chat's scratch copy rather than in the person's own
     * folder: it may edit files, or run commands, which could change them.
     */
    private worksInScratch(agent: Agent): boolean {
        return (
            agent.filesAccess === 'edit' ||
            agent.commandsMode === 'all' ||
            agent.commands.length > 0
        );
    }

    /** The oldest online worker (with every repository of the project, when there is one). */
    private async pickWorker(
        workspaceId: string,
        project: RunProject | null,
        repositories: readonly RunRepository[],
    ): Promise<string> {
        const workers = (await this.deps.workers.list(workspaceId)).filter(({ online }) => online);
        const keys = project?.defaultRepos ?? [];
        const fit = workers.find((worker) =>
            keys.every((key) =>
                repositories
                    .find((repository) => repository.key === key)
                    ?.locations.some((location) => location.workerId === worker.id),
            ),
        );
        if (fit === undefined) throw new NoWorkerOnline(keys.length > 0);
        return fit.id;
    }

    /** The project's repositories with their folders on the worker, the primary one first. */
    private jobProjectOf(
        project: RunProject,
        repositories: readonly RunRepository[],
        workerId: string,
    ): JobProject {
        const repos: JobRepositorySpec[] = project.defaultRepos.map((key, index) => {
            const repository = repositories.find((one) => one.key === key);
            const folder = repository?.locations.find((one) => one.workerId === workerId)?.folder;
            if (repository === undefined || folder === undefined) throw new RepositoryNotOnWorker();
            return {
                key,
                name: repository.name,
                folder,
                mainBranch: repository.mainBranch,
                primary: index === 0,
                remoteUrl: repository.remoteUrl,
                useMcpJson: repository.useMcpJson,
            };
        });
        return { id: project.id, repositories: repos };
    }

    /** Adds the person's message and the queued answer with its job; the messages after. */
    private async queue(
        scope: RunScope,
        conversation: ChatConversation,
        earlier: readonly ChatMessage[],
        what: { text: string; agent: Agent; contents: TicketLibrary; project: JobProject | null },
    ): Promise<ChatMessage[]> {
        const chat = conversation.agentChat;
        if (chat === null) throw new ChatConversationNotFound();
        const left = conversation.spendLeftUsd;
        if (left < MIN_SPEND_LEFT_USD) throw new ChatSpendLimitReached(chat.spendLimitUsd);
        const now = this.deps.clock.now();
        const { agent } = what;
        // After a switch of worker the session stays on the old one: a new session starts.
        const resumeSessionId = chat.freshSession
            ? null
            : ([...earlier]
                  .reverse()
                  .find((message) => message.role === 'assistant' && message.sessionId !== null)
                  ?.sessionId ?? null);
        const asked = ChatMessage.fromPerson({
            id: this.deps.ids.next(),
            conversationId: conversation.id,
            text: what.text,
            model: agent.model,
            readCode: what.project !== null,
            context: null,
            now,
        });
        const jobId = this.deps.ids.next();
        const answer = ChatMessage.answer({
            id: this.deps.ids.next(),
            conversationId: conversation.id,
            model: agent.model,
            readCode: what.project !== null,
            context: null,
            jobId,
            now: new Date(now.getTime() + 1),
        });
        const tools = agent.tools
            .map((id) => what.contents.blocks.find((block) => block.id === id))
            .filter((block): block is Block => block !== undefined);
        const toolNames = blockToolNames(tools);
        // The chat's own MCP servers add to the agent's; on both, the chat's filter wins.
        const mcpServers = chatMcpServersOf(agent.mcpServers, chat.mcpServers);
        const spec: AgentJobSpec = {
            repoAgent: null,
            machineAgent: null,
            agent: {
                ...agent,
                commands: agent.commands.filter((command) => !NOT_IN_CHAT.test(command.trim())),
            },
            ...agentSkillsOf(agent, what.contents),
            ...agentInstructionsOf(agent, what.contents),
            ...agentMcpServersOf({ mcpServers }, what.contents).parts,
            tools: tools.map((block, index) => ({ toolName: toolNames[index] ?? '', block })),
            task: '',
            outputs: [],
            lastRunNotes: null,
            limits: {
                maxTurns: agent.maxTurns ?? DEFAULT_AGENT_CHAT_TURNS,
                maxSpendUsd: left,
                maxMinutes: agent.maxMinutes,
            },
            // Milestones, rules and checks belong to a pipeline step.
            milestones: [],
            rules: [],
            checks: [],
            checkTries: agent.checkTries,
            resumeSessionId,
            memory: { alwaysReads: [...chat.memoryIds], canSave: true },
            feedback: null,
            split: null,
            updateTicket: false,
            restart: null,
            // A chat's agent reads tests and environments, runs them and reports results.
            tests: { access: 'run', run: null, writes: false, selected: [] },
            testFailures: null,
        };
        const answers = earlier.filter((message) => message.role === 'assistant').length;
        const payload: WorkerJob = {
            id: jobId,
            kind: JobKind.enum.chat,
            ticket: {
                id: conversation.id,
                key: CHAT_KEY,
                title: conversation.title,
                description: '',
            },
            project: what.project,
            // The job is for the chat's worker, with its folders filled in already.
            needs: { repos: [], secrets: [], github: null },
            branch: CHAT_BRANCH,
            node: { id: 'chat', title: agent.name },
            attempt: answers + 1,
            inputs: {},
            agent: spec,
            block: null,
            testRun: null,
            runIn: null,
            push: null,
            ciPoll: null,
            branchFrom: null,
            mergeSubTickets: null,
            chat: {
                conversationId: conversation.id,
                messageId: answer.id,
                text: what.text,
                context: null,
                model: agent.model,
                readCode: what.project !== null,
                resumeSessionId,
                summary: summaryOf(earlier),
                limits: {
                    maxTurns: spec.limits.maxTurns ?? DEFAULT_AGENT_CHAT_TURNS,
                    maxBudgetUsd: left,
                },
                editCode: chat.editCode && what.project !== null,
                mcpServers: toolServersOf(mcpServers, chat.mcpServers, what.contents),
                conductor: null,
            },
        };
        const job = Job.queue({
            id: jobId,
            workspaceId: conversation.workspaceId,
            ticketId: conversation.id,
            workerId: conversation.workerId,
            runId: answer.id,
            payload,
            now,
        });
        conversation.touch(conversation.workerId, now);
        conversation.sessionStarted();
        await scope.chats.saveConversation(conversation);
        await scope.chats.addMessage(asked);
        await scope.chats.addMessage(answer);
        await scope.jobs.add(job);
        return [...earlier, asked, answer];
    }

    private assertId(chatId: string): void {
        // Postgres would fail on a malformed id with its own error (22P02).
        if (!Id.safeParse(chatId).success) throw new ChatConversationNotFound();
    }

    private async own(
        chats: ChatRepository,
        input: Member & { chatId: string },
    ): Promise<ChatConversation> {
        this.assertId(input.chatId);
        const conversation = await chats.getConversation(input.chatId);
        if (
            conversation === null ||
            conversation.kind !== ChatKind.Agent ||
            !conversation.isOf(input.userId, input.workspaceId)
        ) {
            throw new ChatConversationNotFound();
        }
        return conversation;
    }

    private async stopRunning(scope: RunScope, messages: readonly ChatMessage[]): Promise<void> {
        const now = this.deps.clock.now();
        for (const message of messages) {
            if (message.over) continue;
            message.stop(now);
            await scope.chats.saveMessage(message);
            const job = message.jobId === null ? null : await scope.jobs.get(message.jobId);
            if (job !== null && !job.over) {
                job.cancel(now);
                await scope.jobs.save(job);
                await recordPartialUsage(scope, job, now);
            }
        }
    }
}
