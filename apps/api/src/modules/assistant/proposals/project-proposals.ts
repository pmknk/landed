import {
    applyPipelineChange,
    emptyPipelineGraph,
    nodeTitle,
    PipelineNodeKind,
    pipelineProblems,
    refStandInId,
    resolveBlockRefs,
    UpdateProjectInput,
    type ChatSuggestion,
    type MadeAgent,
    type Pipeline,
    type PipelineGraph,
    type Project,
    type TicketType,
} from '@landed/contracts';
import { machineAgentsOf, placedItems, repoAgentsOf } from '@landed/run';
import { catalogWithRefs } from './library-proposals';
import type { ProposalDeps } from './proposal-deps';
import {
    adminOnly,
    meta,
    preview,
    ProposalRefused,
    row,
    rows,
    type Applied,
    type Inspection,
    type MadeRef,
    type Person,
    type ProposalContext,
    type ProposalHandler,
    type ProposalOf,
    type UndoRecord,
} from './proposal-kit';
import { changedSince } from './library-proposals';

// Project proposals: a project's settings (name, description, ticket types, memory policy, max
// spend, repositories), its pipelines (create or duplicate, rename, make default, delete), and
// the original pipeline change and note, applied with the project and pipeline contexts' use
// cases as the person (Owners and Admins only, as in the UI).

export const PROJECT_KINDS = [
    'updateProject',
    'createPipeline',
    'renamePipeline',
    'setDefaultPipeline',
    'deletePipeline',
    'pipelineChange',
    'pipelineNote',
] as const;

/**
 * Why a step that uses what earlier steps make cannot be applied yet, naming each step:
 * "Step 1 (Jira Ticket Fetcher) isn't applied yet — apply it first, or Apply all."
 */
function notAppliedYet(refs: readonly string[], made: ReadonlyMap<string, MadeRef>): string {
    const steps = [...new Set(refs)].map((ref) => {
        const one = made.get(ref);
        return one === undefined
            ? `"${ref}"`
            : one.step === undefined
              ? one.name
              : `Step ${one.step} (${one.name})`;
    });
    const verb = steps.length === 1 ? "isn't" : "aren't";
    return `${steps.join(', ')} ${verb} applied yet — apply ${steps.length === 1 ? 'it' : 'them'} first, or Apply all.`;
}

/** What an agent-making step made, as a pipeline block runs it. */
function madeAgentOf(
    made: MadeRef,
    keyOf: (repositoryId: string | null) => string | null,
): MadeAgent {
    const result = made.result ?? null;
    if (result === null) return { name: made.name, id: made.id };
    if (result.place === 'repository' && result.name !== null) {
        const repoKey = keyOf(result.repositoryId);
        if (repoKey !== null) {
            return { name: made.name, id: null, repoAgent: { repoKey, name: result.name } };
        }
    }
    if (result.place === 'machine' && result.name !== null) {
        return { name: made.name, id: null, machineAgent: { name: result.name } };
    }
    return { name: made.name, id: result.itemId ?? made.id };
}

const PUSH_WARNING =
    'This changes a Push & PR step: the step that pushes branches and opens pull requests.';

/** The settings a proposal leaves a project with. */
function changedProject(
    project: Project,
    proposal: ProposalOf<'updateProject'>,
    repositories: readonly { id: string; key: string }[],
): Project {
    let ticketTypes: TicketType[] = project.ticketTypes.map((one) => ({ ...one }));
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    const change = proposal.ticketTypes;
    if (change !== undefined) {
        for (const { from, to } of change.rename) {
            if (!ticketTypes.some(({ name }) => same(name, from))) {
                throw new ProposalRefused(
                    `${project.key} has no ticket type ${from}. Its types: ${project.ticketTypes.map(({ name }) => name).join(', ')}.`,
                );
            }
            ticketTypes = ticketTypes.map((one) =>
                same(one.name, from) ? { ...one, name: to } : one,
            );
        }
        ticketTypes = ticketTypes.filter(
            ({ name }) => !change.remove.some((one) => same(one, name)),
        );
        for (const added of change.add) {
            if (ticketTypes.some(({ name }) => same(name, added.name))) continue;
            ticketTypes.push({ name: added.name, color: added.color });
        }
    }
    let repositoryIds = [...project.repositoryIds];
    if (proposal.repositories !== undefined) {
        const idOf = (key: string) => {
            const found = repositories.find((one) => one.key === key);
            if (found === undefined) {
                throw new ProposalRefused(
                    `The workspace has no repository ${key}. Its repositories: ${repositories.map((one) => one.key).join(', ') || 'none'}.`,
                );
            }
            return found.id;
        };
        const detach = new Set(proposal.repositories.detach.map(idOf));
        repositoryIds = repositoryIds.filter((id) => !detach.has(id));
        for (const key of proposal.repositories.attach) {
            const id = idOf(key);
            if (!repositoryIds.includes(id)) repositoryIds.push(id);
        }
    }
    return {
        ...project,
        name: proposal.name ?? project.name,
        description: proposal.description ?? project.description,
        ticketTypes,
        agentMemories: proposal.agentMemories ?? project.agentMemories,
        maxSpendPerTicketUsd:
            proposal.maxSpendPerTicketUsd === undefined
                ? project.maxSpendPerTicketUsd
                : proposal.maxSpendPerTicketUsd,
        repositoryIds,
    };
}

export class ProjectProposals implements ProposalHandler {
    constructor(private readonly deps: ProposalDeps) {}

    private project(person: Person, projectId: string): Promise<Project> {
        return this.deps.getProject.execute({
            userId: person.userId,
            workspaceId: person.workspaceId,
            projectId,
        });
    }

    private async pipelines(person: Person, projectId: string): Promise<readonly Pipeline[]> {
        return (
            await this.deps.listPipelines.execute({
                userId: person.userId,
                workspaceId: person.workspaceId,
                projectId,
            })
        ).pipelines;
    }

    private async pipeline(
        person: Person,
        projectId: string,
        pipelineId: string | null,
    ): Promise<Pipeline> {
        const all = await this.pipelines(person, projectId);
        const found =
            pipelineId === null
                ? all.find(({ isDefault }) => isDefault)
                : all.find(({ id }) => id === pipelineId);
        if (found === undefined) {
            throw new ProposalRefused(
                `The project has no pipeline ${pipelineId ?? ''}. Its pipelines: ${all.map(({ id, name }) => `${name} (${id})`).join(', ')}.`,
            );
        }
        return this.deps.getPipeline.execute({
            userId: person.userId,
            workspaceId: person.workspaceId,
            projectId,
            pipelineId: found.id,
        });
    }

    private repositories(person: Person) {
        return this.deps.listRepositories.execute({ workspaceId: person.workspaceId });
    }

    /** The pipeline change applied to the pipeline's map, with the refs swapped in. */
    private async changed(
        ctx: ProposalContext,
        proposal: ProposalOf<'pipelineChange'>,
        pipeline: Pipeline,
        forApply: boolean,
    ) {
        const library = await this.deps.library.contentsOf(ctx.userId, ctx.workspaceId);
        const repositories = await this.repositories(ctx);
        const workers = await this.deps.workers.list(ctx.workspaceId);
        const placed = await placedItems(this.deps.library, ctx, repositories, workers);
        const { ops, unknown } = resolveBlockRefs(proposal.ops, (ref) => {
            const made = ctx.refs.get(ref);
            if (made === undefined || (made.kind !== 'block' && made.kind !== 'flow')) return null;
            if (forApply && made.id === null) return null;
            return made.id ?? refStandInId(ref);
        });
        if (unknown.length > 0) {
            throw new ProposalRefused(
                forApply
                    ? notAppliedYet(unknown, ctx.refs)
                    : `No createBlock or createFlow proposal of this answer has the ref ${unknown.join(', ')}; make it first, with that ref.`,
            );
        }
        const keyOf = (id: string | null) =>
            repositories.find((repository) => repository.id === id)?.key ?? null;
        const catalog = {
            ...catalogWithRefs(library, ctx.refs),
            repositoryKeys: new Set(repositories.map(({ key }) => key)),
            agentNames: new Map(library.agents.map(({ id, name }) => [id, name])),
            refs: new Map(
                [...ctx.refs.values()]
                    .filter(({ kind }) => kind === 'agent')
                    .map((made): [string, MadeAgent] => [made.ref, madeAgentOf(made, keyOf)]),
            ),
            repoAgents: repoAgentsOf(placed.agents),
            machineAgents: machineAgentsOf(placed.agents),
        };
        const before: PipelineGraph = pipeline.graph ?? emptyPipelineGraph();
        const result = applyPipelineChange(before, ops, catalog);
        if (result.errors.length > 0) {
            throw new ProposalRefused(
                `The change does not fit ${pipeline.name} (version ${pipeline.version}); read it again with get_pipeline. ${result.errors
                    .map(({ index, message }) => `Operation ${index + 1}: ${message}`)
                    .join(' ')}`,
            );
        }
        if (forApply && Object.keys(result.pending).length > 0) {
            throw new ProposalRefused(notAppliedYet(Object.values(result.pending), ctx.refs));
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
                    `${problem.code}${problem.nodeId ? ` at ${titleOf(problem.nodeId)}` : ''}${problem.output ? ` (output ${problem.output})` : ''}`,
            );
        // Ops that touch a Push & PR block.
        const named = new Set(
            proposal.ops.flatMap((op) =>
                'block' in op
                    ? [op.block]
                    : 'from' in op
                      ? [op.from, ...('to' in op && op.to !== undefined ? [op.to] : [])]
                      : [],
            ),
        );
        const pushTouched = before.nodes.some(
            (node) =>
                node.kind === PipelineNodeKind.enum.push &&
                [...named].some(
                    (ref) =>
                        ref === node.id || ref.toLowerCase() === node.title.trim().toLowerCase(),
                ),
        );
        return { result, warnings, pushTouched };
    }

    async inspect(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Inspection> {
        const blocked = adminOnly(ctx);
        switch (proposal.kind) {
            case 'updateProject': {
                const project = await this.project(ctx, proposal.projectId);
                const repositories = await this.repositories(ctx);
                const next = changedProject(project, proposal, repositories);
                UpdateProjectInput.parse({ ...next, version: project.version });
                const keyOf = (id: string) => repositories.find((one) => one.id === id)?.key ?? id;
                return {
                    title: project.name,
                    projectId: project.id,
                    baseVersion: project.version,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(
                                row('Name', project.name, next.name),
                                row('Description', project.description, next.description),
                                row(
                                    'Ticket types',
                                    project.ticketTypes.map(({ name }) => name),
                                    next.ticketTypes.map(({ name }) => name),
                                ),
                                row('Agent memories', project.agentMemories, next.agentMemories),
                                row(
                                    'Max spend per ticket',
                                    project.maxSpendPerTicketUsd,
                                    next.maxSpendPerTicketUsd,
                                ),
                                row(
                                    'Repositories',
                                    project.repositoryIds.map(keyOf),
                                    next.repositoryIds.map(keyOf),
                                ),
                            ),
                            notes:
                                (proposal.ticketTypes?.rename.length ?? 0) > 0
                                    ? ['Tickets keep the type name they have.']
                                    : [],
                        }),
                    }),
                };
            }
            case 'createPipeline': {
                const project = await this.project(ctx, proposal.projectId);
                const copy =
                    proposal.copyOf === null
                        ? null
                        : await this.pipeline(ctx, proposal.projectId, proposal.copyOf);
                return {
                    title: `${project.name} · ${proposal.name}`,
                    projectId: project.id,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(
                                row('Name', null, proposal.name),
                                row(
                                    'Starts from',
                                    null,
                                    copy === null ? 'an empty map' : `a copy of ${copy.name}`,
                                ),
                                row('Default', null, proposal.makeDefault ? 'yes' : null),
                            ),
                            graph:
                                copy?.graph === null || copy === null
                                    ? null
                                    : { graph: copy.graph, marks: { nodes: {}, edges: {} } },
                        }),
                        undoNote: 'Undo deletes the new pipeline.',
                    }),
                };
            }
            case 'renamePipeline': {
                const pipeline = await this.pipeline(ctx, proposal.projectId, proposal.pipelineId);
                return {
                    title: pipeline.name,
                    projectId: proposal.projectId,
                    pipelineId: pipeline.id,
                    pipelineName: pipeline.name,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(
                                row('Name', pipeline.name, proposal.name),
                                row(
                                    'Description',
                                    pipeline.description,
                                    proposal.description ?? pipeline.description,
                                ),
                            ),
                        }),
                    }),
                };
            }
            case 'setDefaultPipeline': {
                const pipeline = await this.pipeline(ctx, proposal.projectId, proposal.pipelineId);
                const current = await this.pipeline(ctx, proposal.projectId, null);
                if (current.id === pipeline.id) {
                    throw new ProposalRefused(`${pipeline.name} is already the default pipeline.`);
                }
                return {
                    title: pipeline.name,
                    projectId: proposal.projectId,
                    pipelineId: pipeline.id,
                    pipelineName: pipeline.name,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(row('Default pipeline', current.name, pipeline.name)),
                            notes: ['New tickets no pick rule matches run on it.'],
                        }),
                    }),
                };
            }
            case 'deletePipeline': {
                const pipeline = await this.pipeline(ctx, proposal.projectId, proposal.pipelineId);
                if (pipeline.isDefault) {
                    throw new ProposalRefused(
                        "The project's default pipeline cannot be deleted: make another one the default first.",
                    );
                }
                return {
                    title: pipeline.name,
                    projectId: proposal.projectId,
                    pipelineId: pipeline.id,
                    pipelineName: pipeline.name,
                    meta: meta({
                        blocked,
                        confirm: `This deletes the pipeline ${pipeline.name} and its map.`,
                        preview: preview({ notes: [`Deletes ${pipeline.name}.`] }),
                        undoable: false,
                        undoNote: 'A deleted pipeline cannot be brought back.',
                    }),
                };
            }
            case 'pipelineChange': {
                const pipeline = await this.pipeline(ctx, proposal.projectId, proposal.pipelineId);
                const { result, warnings, pushTouched } = await this.changed(
                    ctx,
                    proposal,
                    pipeline,
                    false,
                );
                return {
                    title: `${pipeline.name} · ${proposal.summary}`,
                    projectId: proposal.projectId,
                    pipelineId: pipeline.id,
                    pipelineName: pipeline.name,
                    baseVersion: pipeline.version,
                    warnings,
                    meta: meta({
                        blocked,
                        confirm: pushTouched ? PUSH_WARNING : null,
                        preview: preview({
                            graph: {
                                graph: result.graph,
                                marks: {
                                    nodes: { ...result.marks.nodes } as Record<
                                        string,
                                        'new' | 'changed'
                                    >,
                                    edges: { ...result.marks.edges } as Record<
                                        string,
                                        'new' | 'changed'
                                    >,
                                },
                            },
                            notes:
                                warnings.length > 0
                                    ? [`After it the map still has: ${warnings.join('; ')}`]
                                    : [],
                        }),
                    }),
                };
            }
            case 'pipelineNote': {
                const project = await this.project(ctx, proposal.projectId);
                return {
                    title: project.name,
                    projectId: project.id,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(
                                row(
                                    'Description',
                                    project.description,
                                    noteAdded(project, proposal.text),
                                ),
                            ),
                        }),
                    }),
                };
            }
            default:
                throw new ProposalRefused(`${proposal.kind} is not a project proposal.`);
        }
    }

    async apply(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Applied> {
        const who = { userId: ctx.userId, workspaceId: ctx.workspaceId };
        switch (proposal.kind) {
            case 'updateProject':
            case 'pipelineNote': {
                const project = await this.project(ctx, proposal.projectId);
                const next =
                    proposal.kind === 'pipelineNote'
                        ? { ...project, description: noteAdded(project, proposal.text) }
                        : changedProject(project, proposal, await this.repositories(ctx));
                const saved = await this.deps.updateProject.execute({
                    ...who,
                    projectId: project.id,
                    project: UpdateProjectInput.parse({ ...next, version: project.version }),
                });
                return {
                    result: null,
                    undo: { type: 'restoreProject', project, version: saved.version },
                };
            }
            case 'createPipeline': {
                const before = await this.pipeline(ctx, proposal.projectId, null);
                const made = await this.deps.createPipeline.execute({
                    ...who,
                    projectId: proposal.projectId,
                    pipeline: {
                        name: proposal.name,
                        description: proposal.description,
                        color: proposal.color,
                        copyOf: proposal.copyOf,
                    },
                });
                if (proposal.makeDefault) {
                    await this.deps.setDefaultPipeline.execute({
                        ...who,
                        projectId: proposal.projectId,
                        pipelineId: made.id,
                    });
                }
                return {
                    result: {
                        place: null,
                        itemId: made.id,
                        name: made.name,
                        repositoryId: null,
                        workerId: null,
                        path: `/projects/${proposal.projectId}/pipelines/${made.id}`,
                        prUrl: null,
                        openedInEditor: false,
                    },
                    undo: {
                        type: 'deletePipeline',
                        projectId: proposal.projectId,
                        pipelineId: made.id,
                        defaultBefore: proposal.makeDefault ? before.id : null,
                    },
                };
            }
            case 'renamePipeline': {
                const pipeline = await this.pipeline(ctx, proposal.projectId, proposal.pipelineId);
                await this.deps.updatePipeline.execute({
                    ...who,
                    projectId: proposal.projectId,
                    pipelineId: pipeline.id,
                    details: {
                        name: proposal.name,
                        description: proposal.description ?? pipeline.description,
                        color: pipeline.color,
                    },
                });
                return {
                    result: null,
                    undo: {
                        type: 'renamePipeline',
                        projectId: proposal.projectId,
                        pipelineId: pipeline.id,
                        name: pipeline.name,
                        description: pipeline.description,
                        color: pipeline.color,
                    },
                };
            }
            case 'setDefaultPipeline': {
                const before = await this.pipeline(ctx, proposal.projectId, null);
                await this.deps.setDefaultPipeline.execute({
                    ...who,
                    projectId: proposal.projectId,
                    pipelineId: proposal.pipelineId,
                });
                return {
                    result: null,
                    undo: {
                        type: 'setDefaultPipeline',
                        projectId: proposal.projectId,
                        pipelineId: before.id,
                    },
                };
            }
            case 'deletePipeline': {
                await this.deps.deletePipeline.execute({
                    ...who,
                    projectId: proposal.projectId,
                    pipelineId: proposal.pipelineId,
                });
                return { result: null, undo: null };
            }
            case 'pipelineChange': {
                const pipeline = await this.pipeline(ctx, proposal.projectId, proposal.pipelineId);
                const { result } = await this.changed(ctx, proposal, pipeline, true);
                const saved = await this.deps.savePipeline.execute({
                    ...who,
                    projectId: proposal.projectId,
                    pipelineId: pipeline.id,
                    pipeline: { graph: result.graph, version: pipeline.version },
                });
                return {
                    result: {
                        place: null,
                        itemId: pipeline.id,
                        name: pipeline.name,
                        repositoryId: null,
                        workerId: null,
                        path: `/projects/${proposal.projectId}/pipelines/${pipeline.id}`,
                        prUrl: null,
                        openedInEditor: false,
                    },
                    undo: {
                        type: 'restorePipeline',
                        projectId: proposal.projectId,
                        pipelineId: pipeline.id,
                        graph: pipeline.graph ?? emptyPipelineGraph(),
                        version: saved.version,
                    },
                };
            }
            default:
                throw new ProposalRefused(`${proposal.kind} is not a project proposal.`);
        }
    }

    async undo(person: Person, _proposal: ChatSuggestion, record: UndoRecord): Promise<void> {
        const who = { userId: person.userId, workspaceId: person.workspaceId };
        const projectId = String(record['projectId'] ?? '');
        switch (record.type) {
            case 'restoreProject': {
                const before = record['project'] as Project;
                const current = await this.project(person, before.id);
                if (current.version !== Number(record['version'])) throw changedSince();
                await this.deps.updateProject.execute({
                    ...who,
                    projectId: before.id,
                    project: UpdateProjectInput.parse({ ...before, version: current.version }),
                });
                return;
            }
            case 'deletePipeline': {
                const defaultBefore = record['defaultBefore'];
                if (typeof defaultBefore === 'string') {
                    await this.deps.setDefaultPipeline.execute({
                        ...who,
                        projectId,
                        pipelineId: defaultBefore,
                    });
                }
                await this.deps.deletePipeline.execute({
                    ...who,
                    projectId,
                    pipelineId: String(record['pipelineId']),
                });
                return;
            }
            case 'renamePipeline':
                await this.deps.updatePipeline.execute({
                    ...who,
                    projectId,
                    pipelineId: String(record['pipelineId']),
                    details: {
                        name: String(record['name']),
                        description: String(record['description'] ?? ''),
                        color: record['color'] as Pipeline['color'],
                    },
                });
                return;
            case 'setDefaultPipeline':
                await this.deps.setDefaultPipeline.execute({
                    ...who,
                    projectId,
                    pipelineId: String(record['pipelineId']),
                });
                return;
            case 'restorePipeline': {
                const pipelineId = String(record['pipelineId']);
                const current = await this.pipeline(person, projectId, pipelineId);
                if (current.version !== Number(record['version'])) throw changedSince();
                await this.deps.savePipeline.execute({
                    ...who,
                    projectId,
                    pipelineId,
                    pipeline: { graph: record['graph'] as PipelineGraph, version: current.version },
                });
                return;
            }
            default:
                throw new ProposalRefused('This change cannot be undone.');
        }
    }
}

function noteAdded(project: Project, text: string): string {
    return project.description.trim() === '' ? text : `${project.description.trimEnd()}\n\n${text}`;
}
