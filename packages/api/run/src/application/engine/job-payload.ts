import {
    agentDefaults,
    agentNodeRules,
    MAX_AGENT_NAME_LENGTH,
    blockSecretsOf,
    blockToolNames,
    hasRepoChanges,
    isSecretValue,
    milestoneToolName,
    nodeReposOf,
    JobKind,
    PipelineNodeKind,
    TICKET_FOLDER,
    type Agent,
    type AgentJobSplit,
    type AgentJobSpec,
    type AgentNode,
    type Block,
    type CreateJobEffect,
    type ExpressionValue,
    type JobCheck,
    type JobNeeds,
    type LibraryBlockNode,
    type TicketLibrary,
    type WorkerJob,
} from '@landed/contracts';
import type { AgentUsed, Ticket } from '../../domain/ticket/ticket.aggregate';

/**
 * The job for the engine's effect, with what a worker needs to claim it and, for a Landed
 * agent's block, the agent it was built with; or why it cannot run.
 */
export type JobBuild =
    | {
          readonly kind: 'job';
          readonly payload: WorkerJob;
          readonly needs: JobNeeds;
          readonly agentUsed?: AgentUsed | null;
      }
    | { readonly kind: 'fail'; readonly error: string };

/**
 * The library a job's agent is read from: the workspace's as it is now (`library`), or none —
 * then the ticket's copy, for `source` (`pinned`: the ticket pins agent versions; `copy`: the
 * library could not be read).
 */
export type LiveLibrary =
    | { readonly library: TicketLibrary; readonly source: 'live' }
    | { readonly library: null; readonly source: 'pinned' | 'copy' };

/** The ticket's copy only: what jobs were built from before agents were read live. */
export const PINNED: LiveLibrary = { library: null, source: 'pinned' };

/**
 * The agent of an agent block for a job, and the library its skills, instructions and own
 * blocks are read from: the live library's agent (by id) when there is one; the ticket's copy
 * when the ticket pins agent versions, the library could not be read, or the agent was deleted
 * (`removed`). Null when neither has it.
 */
export function agentForJob(
    ticket: Ticket,
    agentId: string | null,
    live: LiveLibrary,
): { agent: Agent; items: TicketLibrary; source: AgentUsed['source'] } | null {
    if (agentId === null) return null;
    const copy = ticket.library.agents.find(({ id }) => id === agentId);
    if (live.library !== null) {
        const current = live.library.agents.find(({ id }) => id === agentId);
        if (current !== undefined) return { agent: current, items: live.library, source: 'live' };
        return copy === undefined
            ? null
            : {
                  agent: copy,
                  items: ticket.library,
                  // A Conductor draft agent lives only in the ticket's copy: not "removed".
                  source: (ticket.library.draftAgentIds ?? []).includes(agentId)
                      ? 'draft'
                      : 'removed',
              };
    }
    return copy === undefined ? null : { agent: copy, items: ticket.library, source: live.source };
}

/**
 * What an agent block's job takes from its agent and its block: the tools (the agent's, then
 * the block's extra ones), the milestones, rules and checks, the skills and instructions, the
 * limits, and the worker secrets they read. The block's own blocks (extra tools, its rules and
 * checks) are part of the pipeline and come from the ticket's copy; the agent's own blocks,
 * skills and instructions from `items` (the live library when the agent is read live), each
 * falling back to the other.
 */
export function agentPartsOf(
    node: AgentNode,
    agent: Agent,
    copy: TicketLibrary,
    items: TicketLibrary,
): {
    parts: Pick<
        AgentJobSpec,
        | 'tools'
        | 'milestones'
        | 'rules'
        | 'checks'
        | 'checkTries'
        | 'limits'
        | 'skills'
        | 'repoSkills'
        | 'instructions'
        | 'repoInstructions'
        | 'mcpServers'
        | 'workerMcpServers'
    >;
    secrets: string[];
    workerServerNames: string[];
} {
    const copied = new Map(copy.blocks.map((block) => [block.id, block]));
    const current = new Map(items.blocks.map((block) => [block.id, block]));
    const ofBlock = new Set([
        ...node.extraTools,
        ...node.rules.map(({ blockId }) => blockId),
        ...node.checks.flatMap((check) => (check.kind === 'script' ? [check.blockId] : [])),
    ]);
    const blockOf = (id: string): Block | undefined =>
        ofBlock.has(id) ? (copied.get(id) ?? current.get(id)) : (current.get(id) ?? copied.get(id));
    const toolIds = [...new Set([...agent.tools, ...node.extraTools])];
    const tools = toolIds
        .map((id) => blockOf(id))
        .filter((block): block is Block => block !== undefined);
    const toolNames = blockToolNames(tools);
    const all = agentNodeRules(node, agent);
    const rules = all.rules.flatMap((rule) => {
        const block = blockOf(rule.blockId);
        return block === undefined ? [] : [{ rule, block }];
    });
    const checks = all.checks.flatMap((check): JobCheck[] => {
        if (check.kind !== 'script') {
            // A check on an output the block does not have never applies.
            return node.outputs.some(({ key }) => key === check.output)
                ? [{ check, block: null }]
                : [];
        }
        const block = blockOf(check.blockId);
        return block === undefined ? [] : [{ check, block }];
    });
    const servers = agentMcpServersOf(agent, items, copy);
    const secrets = [
        ...servers.secrets,
        ...tools.flatMap(blockSecretsOf),
        ...rules.flatMap(({ block }) => blockSecretsOf(block)),
        ...checks.flatMap(({ block }) => (block === null ? [] : blockSecretsOf(block))),
    ];
    const parts = {
        ...agentSkillsOf(agent, items),
        ...agentInstructionsOf(agent, items),
        ...servers.parts,
        tools: tools.map((block, index) => ({ toolName: toolNames[index] ?? '', block })),
        limits: {
            maxTurns: agent.maxTurns,
            maxSpendUsd: agent.maxSpendUsd,
            maxMinutes: agent.maxMinutes,
        },
        milestones: all.milestones.map((milestone) => ({
            toolName: milestoneToolName(milestone.key),
            milestone,
        })),
        rules,
        checks,
        checkTries: agent.checkTries,
    };
    return {
        parts,
        secrets: [...new Set(secrets)],
        workerServerNames: servers.workerServerNames,
    };
}

/** The keys a block's data reference handed on: a list, or a text that holds one. */
export function repoKeysOfValue(value: ExpressionValue | undefined): string[] | null {
    if (value === undefined || value === null) return null;
    if (Array.isArray(value)) {
        return value.every((item) => typeof item === 'string')
            ? value.map((item) => String(item).trim()).filter((key) => key !== '')
            : null;
    }
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (text.startsWith('[')) {
        try {
            return repoKeysOfValue(JSON.parse(text) as ExpressionValue);
        } catch {
            return null;
        }
    }
    return text.split(/[\s,]+/).filter((key) => key !== '');
}

/** The names of a list, quoted and joined: `"a", "b"`. */
const quoted = (keys: readonly string[]): string => keys.map((key) => `"${key}"`).join(', ');

/**
 * The repositories an agent or a script block works in, by key, the one it starts in first:
 * the project's defaults (a script: the primary one), the block's own, the ticket's, those an
 * upstream block handed on, or none. A key the ticket's workspace did not have is an error.
 */
export function reposOfNode(
    ticket: Ticket,
    node: AgentNode | LibraryBlockNode,
    effect: CreateJobEffect,
): { keys: string[] } | { error: string } {
    const choice = nodeReposOf(node);
    let keys: string[];
    switch (choice.source) {
        case 'project':
            keys =
                node.kind === PipelineNodeKind.enum.agent
                    ? [...ticket.defaultRepos]
                    : ticket.defaultRepos.slice(0, 1);
            break;
        case 'specific':
            keys = [...choice.keys];
            break;
        case 'ticket':
            keys = [...ticket.repos];
            break;
        case 'none':
            keys = [];
            break;
        case 'data': {
            const fromData = repoKeysOfValue(effect.reposValue);
            if (fromData === null) {
                return {
                    error: `${choice.ref} has no list of repository keys, so "${node.title}" does not know which repositories to work in.`,
                };
            }
            keys = fromData;
            break;
        }
    }
    keys = [...new Set(keys)];
    if (node.kind === PipelineNodeKind.enum.block) {
        const runIn = node.repository;
        if (runIn !== null && runIn !== TICKET_FOLDER && !keys.includes(runIn)) {
            if (choice.source === 'project' && node.repos === null) keys = [runIn];
            else {
                return {
                    error: `"${node.title}" runs in the repository "${runIn}", which is not one of its repositories (${keys.length === 0 ? 'none' : quoted(keys)}).`,
                };
            }
        }
    }
    const known = new Set(ticket.repositories.map(({ key }) => key));
    const unknown = keys.filter((key) => !known.has(key));
    if (unknown.length > 0) {
        return {
            error: `"${node.title}" names ${unknown.length === 1 ? 'the repository' : 'the repositories'} ${quoted(unknown)}, which the workspace does not have${known.size === 0 ? '' : ` (it has ${[...known].join(', ')})`}.`,
        };
    }
    return { keys };
}

/**
 * What the worker gets for a job the engine asked for: the ticket, the project's repositories
 * and the branch, the repositories an agent works in or the one a script runs in, the block's resolved inputs and, for an agent, the agent, its skills, its tools,
 * the task, the outputs, its last notes, its limits, its milestones with their rules and the
 * checks before it hands off, and the session to resume. The pipeline (blocks, wires, a
 * block's own settings and blocks) is the copy the ticket's run started with; a Landed agent
 * and its skills, instructions and own blocks are the library's as they are now (`live`),
 * unless the ticket pins agent versions or the agent was deleted (`agentForJob`). A Push & PR block's job carries its settings with the pull request's title and body
 * filled in; a CI wait's poll job the pushed commits it looks at. Blocks carry the names of the
 * secrets they read, never a value. Null when the block cannot run (its agent or block is
 * missing from the copy).
 */
export function jobPayloadOf(
    ticket: Ticket,
    effect: CreateJobEffect,
    jobId: string,
    split: AgentJobSplit | null = null,
    live: LiveLibrary = PINNED,
): JobBuild {
    const missing: JobBuild = {
        kind: 'fail',
        error: "The block's agent or library block is missing from this ticket.",
    };
    const node = ticket.runGraph.nodes.find(({ id }) => id === effect.nodeId);
    const library = ticket.library;
    const blocksById = new Map(library.blocks.map((block) => [block.id, block]));
    const common = {
        id: jobId,
        ticket: {
            id: ticket.id,
            key: ticket.key,
            title: ticket.title,
            description: ticket.description,
            type: ticket.type,
            labels: [...ticket.labels],
            priority: ticket.priority,
            agentNotes: ticket.agentNotes.map(({ title, body, agentName, blockTitle }) => ({
                title,
                body,
                by: `${agentName} (${blockTitle})`,
            })),
        },
        // A child run of a test run in a temporary folder has no project. The repositories'
        // folders are filled in when a worker claims the job.
        project:
            ticket.kind === 'child' && ticket.repositories.length === 0
                ? null
                : { id: ticket.projectId, repositories: [] },
        needs: { repos: [], secrets: [], github: null },
        branch: ticket.branch,
        attempt: effect.attempt,
        inputs: { ...effect.inputs },
        testRun: null,
        runIn: null,
        push: null,
        ciPoll: null,
        // A sub-ticket an agent made starts its branch from its parent's.
        branchFrom: ticket.origin?.branchFrom ?? null,
        mergeSubTickets: null,
        chat: null,
    };
    if (node?.kind === PipelineNodeKind.enum.agent) {
        const repoAgent = node.repoAgent;
        const machineAgent = repoAgent === null ? node.machineAgent : null;
        const fileAgent = repoAgent ?? machineAgent;
        const found =
            fileAgent === null
                ? agentForJob(ticket, node.agentId, live)
                : { agent: repoAgentStandIn(fileAgent.name), items: library, source: null };
        if (found === null) return missing;
        const agent = found.agent;
        const repos = reposOfNode(ticket, node, effect);
        if ('error' in repos) return { kind: 'fail', error: repos.error };
        // A repository agent is read from its repository's worktree, so the step has it.
        if (repoAgent !== null && !repos.keys.includes(repoAgent.repoKey)) {
            if (!ticket.repositories.some(({ key }) => key === repoAgent.repoKey)) {
                return {
                    kind: 'fail',
                    error: `"${node.title}" runs the agent ${repoAgent.name} of the repository "${repoAgent.repoKey}", which the workspace does not have.`,
                };
            }
            repos.keys.push(repoAgent.repoKey);
        }
        const { secrets, parts, workerServerNames } = agentPartsOf(
            node,
            agent,
            library,
            found.items,
        );
        const needs = {
            repos: repos.keys,
            secrets,
            github: null,
            ...(workerServerNames.length > 0 ? { mcpServers: workerServerNames } : {}),
            ...(machineAgent !== null ? { machineAgents: [machineAgent.name] } : {}),
        };
        const payload: WorkerJob = {
            ...common,
            needs,
            kind: JobKind.enum.agent,
            node: { id: node.id, title: node.title },
            agent: {
                agent,
                repoAgent:
                    repoAgent === null
                        ? null
                        : { repositoryKey: repoAgent.repoKey, name: repoAgent.name },
                machineAgent: machineAgent === null ? null : { name: machineAgent.name },
                ...parts,
                task: effect.task ?? node.instructions,
                outputs: node.outputs,
                lastRunNotes: effect.lastRunNotes,
                resumeSessionId: effect.resumeSessionId,
                memory: { alwaysReads: [...node.memories], canSave: node.canSaveMemories },
                feedback: effect.feedback ?? null,
                split: node.maySplit ? split : null,
                // A child run's step would change the child, which nobody sees.
                updateTicket: node.mayUpdateTicket && ticket.kind !== 'child',
                restart: effect.restart ?? null,
                tests:
                    node.tests === undefined || node.tests.access === 'none'
                        ? null
                        : {
                              access: node.tests.access,
                              run: node.tests.run,
                              writes: node.tests.writes,
                              selected: [],
                          },
                testFailures: effect.testFailures ?? null,
            },
            block: null,
        };
        const agentUsed =
            found.source === null
                ? null
                : {
                      agentId: agent.id,
                      version: agent.version,
                      commandsMode: agent.commandsMode,
                      source: found.source,
                  };
        return { kind: 'job', payload, needs, agentUsed };
    }
    if (node?.kind === PipelineNodeKind.enum.push) {
        const text = (name: string) => {
            const value = effect.inputs[name];
            return typeof value === 'string' ? value : '';
        };
        const touched = ticket.run.repoChanges;
        const keys =
            node.repositories === 'picked'
                ? [...node.repositoryKeys]
                : node.repositories === 'all'
                  ? touched.map(({ key }) => key)
                  : touched.filter(hasRepoChanges).map(({ key }) => key);
        const needs = { repos: [...new Set(keys)], secrets: [], github: node.tokenSecret };
        const payload: WorkerJob = {
            ...common,
            needs,
            inputs: {},
            kind: JobKind.enum.push,
            node: { id: node.id, title: node.title },
            agent: null,
            block: null,
            push: {
                repositories: node.repositories,
                repositoryKeys: [...node.repositoryKeys],
                remote: node.remote,
                openPr: node.openPr,
                draft: node.draft,
                title: text('title') || `${ticket.key}: ${ticket.title}`,
                body: text('body'),
                tokenSecret: node.tokenSecret,
            },
        };
        return { kind: 'job', payload, needs };
    }
    if (node?.kind === PipelineNodeKind.enum.wait && node.mode === 'subTickets') {
        const subTickets = effect.mergeSubTickets ?? [];
        if (subTickets.length === 0) return missing;
        // It merges in the ticket's worktrees, made where the sub-tickets' branches are.
        const repos = [...new Set(subTickets.flatMap(({ repos: keys }) => keys))];
        const needs = { repos, secrets: [], github: null };
        const payload: WorkerJob = {
            ...common,
            needs,
            inputs: {},
            kind: JobKind.enum.mergeSubTickets,
            node: { id: node.id, title: node.title },
            agent: null,
            block: null,
            mergeSubTickets: {
                subTickets: subTickets.map((one) => ({ ...one, repos: [...one.repos] })),
            },
        };
        return { kind: 'job', payload, needs };
    }
    if (node?.kind === PipelineNodeKind.enum.wait) {
        const targets = effect.waitTargets ?? [];
        if (node.mode !== 'ci' || targets.length === 0) return missing;
        // A target whose GitHub repository was recorded at push time is polled from any
        // worker; one without (pushed before Landed recorded it) needs its worktree.
        const local = targets.filter(({ github }) => github === null).map(({ repo }) => repo);
        const needs = { repos: [...new Set(local)], secrets: [], github: node.tokenSecret };
        const payload: WorkerJob = {
            ...common,
            needs,
            inputs: {},
            kind: JobKind.enum.ciPoll,
            node: { id: node.id, title: node.title },
            agent: null,
            block: null,
            ciPoll: {
                targets: targets.map((target) => ({ ...target })),
                workflows: [...node.workflows],
                tokenSecret: node.tokenSecret,
            },
        };
        return { kind: 'job', payload, needs };
    }
    if (node?.kind === PipelineNodeKind.enum.block) {
        const block = node.blockId === null ? undefined : blocksById.get(node.blockId);
        if (block === undefined || block.kind === 'subpipeline') return missing;
        let repoKeys: string[] = [];
        if (block.kind === 'script') {
            const repos = reposOfNode(ticket, node, effect);
            if ('error' in repos) return { kind: 'fail', error: repos.error };
            repoKeys = repos.keys;
        }
        const needs = { repos: repoKeys, secrets: blockSecretsOf(block), github: null };
        const payload: WorkerJob = {
            ...common,
            needs,
            kind: block.kind,
            node: { id: node.id, title: node.title },
            runIn: block.kind === 'script' ? node.repository : null,
            agent: null,
            block,
        };
        return { kind: 'job', payload, needs };
    }
    return missing;
}

/** The id of a repository agent's stand-in: it is no agent of the library. */
const REPO_AGENT_STAND_IN_ID = '00000000-0000-4000-8000-000000000000';

/**
 * What a repository agent's job carries as its agent until the worker reads the file: a new
 * agent's defaults (limits, no skills or tools of its own) under the file's name.
 */
function repoAgentStandIn(name: string): Agent {
    const at = new Date(0).toISOString();
    return {
        ...agentDefaults(),
        name: name.slice(0, MAX_AGENT_NAME_LENGTH),
        id: REPO_AGENT_STAND_IN_ID,
        template: null,
        version: 1,
        createdAt: at,
        updatedAt: at,
        commandsAllowedBy: null,
        commandsAllowedAt: null,
    };
}

/**
 * An agent's skills for its job: its Landed skills as the library copy has them, and its Repo
 * skills by repository key (the worker reads each from the ticket's branch, when the step works
 * in that repository). A skill the copy no longer has is left out.
 */
export function agentSkillsOf(
    agent: Pick<Agent, 'skills'>,
    library: Pick<TicketLibrary, 'skills' | 'repoKeys'>,
): Pick<AgentJobSpec, 'skills' | 'repoSkills'> {
    const skills = agent.skills.flatMap((ref) => {
        if (ref.kind !== 'landed') return [];
        const skill = library.skills.find(({ id }) => id === ref.skillId);
        return skill === undefined ? [] : [skill];
    });
    const repoSkills = agent.skills.flatMap((ref) => {
        if (ref.kind !== 'repo') return [];
        const repositoryKey = library.repoKeys[ref.repositoryId];
        return repositoryKey === undefined ? [] : [{ repositoryKey, folder: ref.folder }];
    });
    return { skills, repoSkills };
}

/**
 * An agent's instructions for its job: its Landed instructions as the library copy has them,
 * and its Repo instructions by repository key (Claude Code loads them itself when the step
 * works in that repository; the worker checks and logs them). One the copy no longer has is
 * left out.
 */
export function agentInstructionsOf(
    agent: Pick<Agent, 'instructionRefs'>,
    library: Pick<TicketLibrary, 'instructions' | 'repoKeys'>,
): Pick<AgentJobSpec, 'instructions' | 'repoInstructions'> {
    const instructions = agent.instructionRefs.flatMap((ref) => {
        if (ref.kind !== 'landed') return [];
        const instruction = library.instructions.find(({ id }) => id === ref.instructionId);
        return instruction === undefined ? [] : [instruction];
    });
    const repoInstructions = agent.instructionRefs.flatMap((ref) => {
        if (ref.kind !== 'repo') return [];
        const repositoryKey = library.repoKeys[ref.repositoryId];
        return repositoryKey === undefined ? [] : [{ repositoryKey, name: ref.name }];
    });
    return { instructions, repoInstructions };
}

/**
 * An agent's MCP servers for its job: each attached server as `library` has it (else as
 * `fallback`, the ticket's copy, has it), with the agent's filter and the tools its last test
 * listed; and the worker secrets their env values and headers read. A server deleted from both
 * is left out.
 */
export function agentMcpServersOf(
    agent: Pick<Agent, 'mcpServers'>,
    library: Pick<TicketLibrary, 'mcpServers'> & Partial<Pick<TicketLibrary, 'workerMcpServers'>>,
    fallback?: Pick<TicketLibrary, 'mcpServers'> & Partial<Pick<TicketLibrary, 'workerMcpServers'>>,
): {
    parts: Pick<AgentJobSpec, 'mcpServers' | 'workerMcpServers'>;
    secrets: string[];
    /** The servers from workers it uses, by name: a claim prefers a worker that has them. */
    workerServerNames: string[];
} {
    const secrets: string[] = [];
    // A server from workers: by name only, the worker copies it from its own config. A
    // library server of the same name wins (the worker logs it).
    const workerMcpServers = agent.mcpServers.flatMap((attached) => {
        const item =
            library.workerMcpServers?.find(({ id }) => id === attached.serverId) ??
            fallback?.workerMcpServers?.find(({ id }) => id === attached.serverId);
        if (item === undefined) return [];
        return [
            {
                name: item.name,
                filter: { mode: attached.mode, tools: [...attached.tools] },
                knownTools: item.tools === null ? null : item.tools.map((tool) => tool.name),
                enabled: item.enabled,
            },
        ];
    });
    const mcpServers = agent.mcpServers.flatMap((attached) => {
        const item =
            library.mcpServers.find(({ id }) => id === attached.serverId) ??
            fallback?.mcpServers.find(({ id }) => id === attached.serverId);
        if (item === undefined) return [];
        const { name, transport, command, args, url, env, headers } = item;
        for (const { value } of [...env, ...headers]) {
            if (isSecretValue(value)) secrets.push(value.secret);
        }
        return [
            {
                server: { name, transport, command, args, url, env, headers },
                filter: { mode: attached.mode, tools: [...attached.tools] },
                knownTools: item.tools === null ? null : item.tools.map((tool) => tool.name),
            },
        ];
    });
    const libraryNames = new Set(mcpServers.map(({ server }) => server.name));
    return {
        parts: { mcpServers, workerMcpServers },
        secrets: [...new Set(secrets)],
        workerServerNames: workerMcpServers
            .filter(({ name }) => !libraryNames.has(name))
            .map(({ name }) => name),
    };
}
