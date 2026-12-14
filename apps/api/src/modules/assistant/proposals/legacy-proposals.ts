import {
    agentDefaults,
    agentFileNameOfName,
    agentFileTextOf,
    CreateAgentInput,
    CreateSkillInput,
    SkillInvocation,
    UpdateAgentInput,
    UpdateSkillInput,
    type Agent,
    type ChatSuggestion,
    type SkillRef,
} from '@landed/contracts';
import { placedItems } from '@landed/run';
import { changedSince } from './library-proposals';
import type { ProposalDeps } from './proposal-deps';
import {
    adminOnly,
    meta,
    preview,
    ProposalRefused,
    rows,
    row,
    type Applied,
    type Inspection,
    type Person,
    type ProposalContext,
    type ProposalHandler,
    type UndoRecord,
} from './proposal-kit';

// The original suggestions, applied by the API too (Apply all, Undo): an agent's instructions,
// a skill's body, a skill added to an agent, a draft's description, and a skill or an agent
// made in Landed. A skill or agent for a repository or a machine is still made from its card.

export const LEGACY_KINDS = [
    'agentInstructions',
    'skillBody',
    'addSkillToAgent',
    'ticketDescription',
    'createSkill',
    'createAgent',
] as const;

export class LegacyProposals implements ProposalHandler {
    constructor(private readonly deps: ProposalDeps) {}

    private async agent(person: Person, agentId: string): Promise<Agent> {
        const library = await this.deps.library.contentsOf(person.userId, person.workspaceId);
        const agent = library.agents.find(({ id }) => id === agentId);
        if (agent === undefined) throw new ProposalRefused(`There is no agent ${agentId}.`);
        return agent;
    }

    /**
     * The file a repository or machine skill or agent would overwrite, with its text as last
     * scanned (agents); null when nothing is there (or it goes to Landed).
     */
    private async replaces(
        ctx: ProposalContext,
        proposal: Extract<ChatSuggestion, { kind: 'createSkill' | 'createAgent' }>,
    ): Promise<{ path: string; where: string; before: string | null } | null> {
        if (proposal.place === 'landed') return null;
        const [repositories, workers] = await Promise.all([
            this.deps.listRepositories.execute({ workspaceId: ctx.workspaceId }),
            this.deps.workers.list(ctx.workspaceId),
        ]);
        const placed = await placedItems(this.deps.library, ctx, repositories, workers);
        const machine = proposal.place === 'machine';
        const fits = (one: { repoKey: string | null; workerId: string | null }) =>
            machine
                ? one.workerId !== null &&
                  (proposal.workerId === null || one.workerId === proposal.workerId)
                : one.repoKey !== null && one.repoKey === proposal.repoKey;
        const workerName = (id: string | null) => workers.find((one) => one.id === id)?.name ?? '';
        if (proposal.kind === 'createSkill') {
            const found = placed.skills.find(
                (one) => fits(one) && one.folder.toLowerCase() === proposal.name.toLowerCase(),
            );
            if (found === undefined) return null;
            return {
                path: found.path,
                where: machine ? workerName(found.workerId) : '',
                before: null,
            };
        }
        const fileName = agentFileNameOfName(proposal.name);
        const found = placed.agents.find((one) => fits(one) && one.name.toLowerCase() === fileName);
        if (found === undefined) return null;
        return {
            path: found.path,
            where: machine ? workerName(found.workerId) : '',
            before: found.text,
        };
    }

    async inspect(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Inspection> {
        const blocked = adminOnly(ctx);
        switch (proposal.kind) {
            case 'agentInstructions': {
                const agent = await this.agent(ctx, proposal.agentId);
                return {
                    title: agent.name,
                    baseVersion: agent.version,
                    meta: meta({
                        blocked,
                        preview: preview({
                            code: {
                                language: 'markdown',
                                text: proposal.newText,
                                before: agent.instructions,
                            },
                        }),
                    }),
                };
            }
            case 'skillBody':
            case 'addSkillToAgent':
                return { title: proposal.title, meta: meta({ blocked }) };
            case 'ticketDescription':
                return {
                    title: proposal.title,
                    projectId: proposal.projectId,
                    number: proposal.number,
                    meta: meta({ undoNote: 'Undo puts the description back while it is a draft.' }),
                };
            case 'createSkill':
            case 'createAgent': {
                const replaces = await this.replaces(ctx, proposal);
                const isSkill = proposal.kind === 'createSkill';
                return {
                    title: proposal.name,
                    meta: meta({
                        blocked,
                        // A file that is there already is replaced only after a confirm.
                        confirm:
                            replaces === null
                                ? null
                                : `Replaces ${replaces.path}${replaces.where === '' ? '' : ` on ${replaces.where}`}: the file there is overwritten.`,
                        undoable: proposal.place === 'landed',
                        undoNote:
                            proposal.place === 'landed'
                                ? `Undo deletes the ${isSkill ? 'skill' : 'agent'}.`
                                : 'Made in a repository (pull request) or on a machine: Undo cannot take it back.',
                        preview: preview({
                            fields: rows(
                                row('Where', null, proposal.place),
                                replaces === null ? null : row('Replaces', null, replaces.path),
                            ),
                            code:
                                replaces?.before == null || proposal.kind !== 'createAgent'
                                    ? null
                                    : {
                                          language: 'markdown',
                                          text: agentFileTextOf(proposal),
                                          before: replaces.before,
                                      },
                            notes:
                                replaces === null
                                    ? []
                                    : [
                                          `replaces ${replaces.path}: ${isSkill ? 'a skill' : 'an agent'} with this name is already there; applying overwrites it.`,
                                      ],
                        }),
                    }),
                };
            }
            default:
                throw new ProposalRefused(
                    `${proposal.kind} is not one of the original suggestions.`,
                );
        }
    }

    async apply(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Applied> {
        const who = { userId: ctx.userId, workspaceId: ctx.workspaceId };
        switch (proposal.kind) {
            case 'agentInstructions':
            case 'addSkillToAgent': {
                const agent = await this.agent(ctx, proposal.agentId);
                const change: Partial<Agent> =
                    proposal.kind === 'agentInstructions'
                        ? { instructions: proposal.newText }
                        : agent.skills.some(
                                (one) => one.kind === 'landed' && one.skillId === proposal.skillId,
                            )
                          ? {}
                          : {
                                skills: [
                                    ...agent.skills,
                                    { kind: 'landed', skillId: proposal.skillId },
                                ],
                            };
                const saved = await this.deps.updateAgent.execute({
                    ...who,
                    agentId: agent.id,
                    agent: UpdateAgentInput.parse({ ...agent, ...change, version: agent.version }),
                });
                return {
                    result: null,
                    undo: { type: 'restoreAgent', agent, version: saved.version },
                };
            }
            case 'skillBody': {
                const skill = await this.deps.getSkill.execute({
                    ...who,
                    skillId: proposal.skillId,
                });
                const saved = await this.deps.updateSkill.execute({
                    ...who,
                    skillId: skill.id,
                    skill: UpdateSkillInput.parse({ ...skill, body: proposal.newText }),
                });
                return {
                    result: null,
                    undo: {
                        type: 'restoreSkillBody',
                        skillId: skill.id,
                        body: skill.body,
                        version: saved.version,
                    },
                };
            }
            case 'ticketDescription': {
                const found = await this.deps.tickets.get(ctx.workspaceId, proposal.ticketId);
                if (found === null) throw new ProposalRefused('There is no such ticket.');
                const where = { ...who, projectId: found.projectId, number: String(found.number) };
                const ticket = await this.deps.getTicket.execute(where);
                await this.deps.editDraft.execute({
                    ...where,
                    ticket: {
                        title: ticket.title,
                        description: proposal.newText,
                        type: ticket.type,
                        labels: [...ticket.labels],
                        repos: ticket.repos === null ? null : [...ticket.repos],
                    },
                });
                return {
                    result: null,
                    undo: {
                        type: 'restoreDescription',
                        projectId: found.projectId,
                        number: found.number,
                        description: ticket.description,
                    },
                };
            }
            case 'createSkill': {
                if (proposal.place !== 'landed') {
                    throw new ProposalRefused(
                        'A skill for a repository or a machine is made from its card.',
                    );
                }
                const made = await this.deps.createSkill.execute({
                    ...who,
                    skill: CreateSkillInput.parse({
                        name: proposal.name,
                        folderName: proposal.name,
                        description: proposal.description,
                        invocation: SkillInvocation.enum.auto,
                        body: proposal.body,
                        files: [],
                    }),
                });
                return {
                    result: landed(made.id, made.folderName),
                    undo: { type: 'deleteSkill', skillId: made.id },
                };
            }
            case 'createAgent': {
                if (proposal.place !== 'landed') {
                    throw new ProposalRefused(
                        'An agent for a repository or a machine is made from its card.',
                    );
                }
                const library = await this.deps.library.contentsOf(ctx.userId, ctx.workspaceId);
                const skills: SkillRef[] = proposal.skills.flatMap((wanted): SkillRef[] => {
                    const made = ctx.refs.get(wanted);
                    if (made !== undefined) {
                        if (made.id === null) {
                            throw new ProposalRefused(
                                `Apply the proposal that makes ${made.name} first.`,
                            );
                        }
                        return [{ kind: 'landed', skillId: made.id }];
                    }
                    const skill = library.skills.find(
                        ({ id, folderName, name }) =>
                            id === wanted || folderName === wanted || name === wanted,
                    );
                    return skill === undefined ? [] : [{ kind: 'landed', skillId: skill.id }];
                });
                const made = await this.deps.createAgent.execute({
                    ...who,
                    agent: CreateAgentInput.parse({
                        ...agentDefaults(),
                        name: proposal.name,
                        description: proposal.description,
                        model: proposal.model,
                        instructions: proposal.instructions,
                        skills,
                        template: null,
                    }),
                });
                return {
                    result: landed(made.id, made.name),
                    undo: { type: 'deleteAgent', agentId: made.id },
                };
            }
            default:
                throw new ProposalRefused(
                    `${proposal.kind} is not one of the original suggestions.`,
                );
        }
    }

    async undo(person: Person, _proposal: ChatSuggestion, record: UndoRecord): Promise<void> {
        const who = { userId: person.userId, workspaceId: person.workspaceId };
        switch (record.type) {
            case 'restoreAgent': {
                const before = record['agent'] as Agent;
                const current = await this.agent(person, before.id);
                if (current.version !== Number(record['version'])) throw changedSince();
                await this.deps.updateAgent.execute({
                    ...who,
                    agentId: before.id,
                    agent: UpdateAgentInput.parse({ ...before, version: current.version }),
                });
                return;
            }
            case 'restoreSkillBody': {
                const skill = await this.deps.getSkill.execute({
                    ...who,
                    skillId: String(record['skillId']),
                });
                if (skill.version !== Number(record['version'])) throw changedSince();
                await this.deps.updateSkill.execute({
                    ...who,
                    skillId: skill.id,
                    skill: UpdateSkillInput.parse({ ...skill, body: String(record['body']) }),
                });
                return;
            }
            case 'restoreDescription': {
                const where = {
                    ...who,
                    projectId: String(record['projectId']),
                    number: String(record['number']),
                };
                const ticket = await this.deps.getTicket.execute(where);
                await this.deps.editDraft.execute({
                    ...where,
                    ticket: {
                        title: ticket.title,
                        description: String(record['description']),
                        type: ticket.type,
                        labels: [...ticket.labels],
                        repos: ticket.repos === null ? null : [...ticket.repos],
                    },
                });
                return;
            }
            case 'deleteSkill':
                await this.deps.deleteSkill.execute({ ...who, skillId: String(record['skillId']) });
                return;
            case 'deleteAgent':
                await this.deps.deleteAgent.execute({ ...who, agentId: String(record['agentId']) });
                return;
            default:
                throw new ProposalRefused('This change cannot be undone.');
        }
    }
}

const landed = (itemId: string, name: string) => ({
    place: 'landed' as const,
    itemId,
    name,
    repositoryId: null,
    workerId: null,
    path: null,
    prUrl: null,
    openedInEditor: false,
});
