import {
    AddPageInput,
    applyPipelineChange,
    BlockSettings,
    catalogOfLibrary,
    CreateMemoryInput,
    looksLikeSecret,
    McpServerSettings,
    type McpServerItem,
    PipelineNodeKind,
    refStandInId,
    resolveBlockRefs,
    subPipelineProblems,
    UpdateAgentInput,
    UpdateBlockInput,
    type Agent,
    type Block,
    type ChatSuggestion,
    type PipelineChangeOp,
    type PipelineGraph,
    type PipelineNode,
    type SubPipelineBlock,
    type SubPipelineOutput,
    type TicketLibrary,
    MCP_PREREQUISITES,
    mcpServerFromTemplate,
    mcpTemplateOf,
    type McpTemplateUse,
} from '@landed/contracts';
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
    type Person,
    type ProposalContext,
    type ProposalHandler,
    type ProposalOf,
    type UndoRecord,
} from './proposal-kit';

// Library proposals: blocks (HTTP, script, MCP), flows (sub-pipelines), Landed instructions,
// memories, pages written in Landed, and a Landed agent's settings. Each applies with the
// library's (or pages') own use cases as the person, so their role checks hold.

type Kind =
    | 'createBlock'
    | 'updateBlock'
    | 'deleteBlock'
    | 'createFlow'
    | 'updateFlow'
    | 'createInstruction'
    | 'updateInstruction'
    | 'deleteInstruction'
    | 'createMemory'
    | 'updateMemory'
    | 'archiveMemory'
    | 'createPage'
    | 'updateAgent'
    | 'createMcpServer';

export const LIBRARY_KINDS: readonly Kind[] = [
    'createBlock',
    'updateBlock',
    'deleteBlock',
    'createFlow',
    'updateFlow',
    'createInstruction',
    'updateInstruction',
    'deleteInstruction',
    'createMemory',
    'updateMemory',
    'archiveMemory',
    'createPage',
    'updateAgent',
    'createMcpServer',
];

const DELETE_WARNING = 'This deletes it. Pipelines and agents that use it may stop working.';

/** The code a script or a request shows, for the card's read-only code view. */
function codeOf(settings: BlockSettings): { language: string; text: string } | null {
    if (settings.kind === 'script') {
        const language =
            settings.script.language === 'node'
                ? 'javascript'
                : settings.script.language === 'python'
                  ? 'python'
                  : settings.script.language === 'bash'
                    ? 'bash'
                    : 'plain';
        return { language, text: settings.script.code || settings.script.path };
    }
    if (settings.kind === 'http') {
        const headers = settings.request.headers
            .map(({ name, value }) =>
                typeof value === 'string'
                    ? `${name}: ${value}`
                    : `${name}: <secret ${value.secret}>`,
            )
            .join('\n');
        return {
            language: 'plain',
            text: `${settings.request.method} ${settings.request.url}\n${headers}${settings.request.body === '' ? '' : `\n\n${settings.request.body}`}`,
        };
    }
    if (settings.kind === 'mcp') {
        return {
            language: 'json',
            text: JSON.stringify({ server: settings.server, tool: settings.tool }, null, 2),
        };
    }
    return null;
}

/** Plain values that look like a key or a token: a worker secret is named instead. */
function refuseSecrets(settings: BlockSettings): void {
    const literals: string[] = [];
    if (settings.kind === 'http') {
        for (const header of settings.request.headers) {
            if (typeof header.value === 'string') literals.push(header.value);
        }
        literals.push(settings.request.url, settings.request.body);
    }
    if (settings.kind === 'mcp') {
        for (const one of [...settings.server.env, ...settings.server.headers]) {
            if (typeof one.value === 'string') literals.push(one.value);
        }
    }
    if (settings.kind === 'script') literals.push(settings.script.code);
    if (literals.some((text) => looksLikeSecret(text))) {
        throw new ProposalRefused(
            'A value looks like a key or a token. Never put secrets in a proposal: read a worker secret by name instead ({"secret": "NAME"} in a header or env value).',
        );
    }
}

function blockRows(before: BlockSettings | null, after: BlockSettings) {
    return rows(
        row('Name', before?.name, after.name),
        row('Kind', before?.kind, after.kind),
        row('When to use it', before?.description, after.description),
        row(
            'Inputs',
            before?.inputs.map(({ name }) => name),
            after.inputs.map(({ name }) => name),
        ),
        row(
            'Outputs',
            before?.outputs.map(({ label }) => label),
            after.outputs.map(({ label }) => label),
        ),
        row('Agents may call it', before?.usableAsTool, after.usableAsTool),
    );
}

const settingsOf = (block: Block): BlockSettings => {
    const settings: Partial<Block> = { ...block };
    delete settings.id;
    delete settings.version;
    delete settings.createdAt;
    delete settings.updatedAt;
    return settings as BlockSettings;
};

/** A flow's map from an Input node and one Output node per output, changed by the ops. */
function flowGraph(
    base: PipelineGraph,
    ops: readonly PipelineChangeOp[],
    library: TicketLibrary,
    refs: ProposalContext['refs'],
    inputNames: readonly string[],
): {
    graph: PipelineGraph;
    marks: { nodes: Record<string, 'new' | 'changed'>; edges: Record<string, 'new' | 'changed'> };
} {
    const { ops: resolved, unknown } = resolveBlockRefs(ops, (ref) => {
        const made = refs.get(ref);
        if (made === undefined || (made.kind !== 'block' && made.kind !== 'flow')) return null;
        return made.id ?? refStandInId(ref);
    });
    if (unknown.length > 0) {
        throw new ProposalRefused(
            `No createBlock or createFlow proposal of this answer has the ref ${unknown.join(', ')}; make it first, with that ref.`,
        );
    }
    const catalog = catalogWithRefs(library, refs);
    const result = applyPipelineChange(base, resolved, {
        ...catalog,
        inputNames,
        agentNames: new Map(library.agents.map(({ id, name }) => [id, name])),
        refs: new Map(
            [...refs.values()]
                .filter(({ kind }) => kind === 'agent')
                .map(({ ref, name, id }) => [ref, { name, id }]),
        ),
    });
    if (result.errors.length > 0) {
        throw new ProposalRefused(
            `The flow's map does not fit: ${result.errors
                .map(({ index, message }) => `operation ${index + 1}: ${message}`)
                .join(' ')}`,
        );
    }
    return {
        graph: result.graph,
        marks: {
            nodes: { ...result.marks.nodes } as Record<string, 'new' | 'changed'>,
            edges: { ...result.marks.edges } as Record<string, 'new' | 'changed'>,
        },
    };
}

/** The library's catalog with stand-ins for the blocks and flows earlier proposals make. */
export function catalogWithRefs(library: TicketLibrary, refs: ProposalContext['refs']) {
    const catalog = catalogOfLibrary(library);
    const blocks = new Map(catalog.blocks);
    for (const made of refs.values()) {
        if (made.kind !== 'block' && made.kind !== 'flow') continue;
        const id = made.id ?? refStandInId(made.ref);
        if (blocks.has(id)) continue;
        blocks.set(id, {
            name: made.name,
            kind: made.kind === 'flow' ? 'subpipeline' : 'script',
            usableAsTool: false,
            inputs: [],
            outputs: made.outputs.map(({ key, label, fields }) => ({
                key,
                label,
                fields: fields.map((name) => ({ name, source: `$.${name}` })),
            })),
        });
    }
    return { ...catalog, blocks };
}

/** A new flow's map before its ops: Input, and an Output node per output. */
function newFlowBase(outputs: readonly SubPipelineOutput[]): PipelineGraph {
    const nodes: PipelineNode[] = [
        { id: 'input', kind: PipelineNodeKind.enum.input, position: { x: 0, y: 0 } },
        ...outputs.map(
            (output, index): PipelineNode => ({
                id: `output-${output.key}`,
                kind: PipelineNodeKind.enum.output,
                position: { x: index * 260, y: 680 },
                output: output.key,
            }),
        ),
    ];
    return { nodes, edges: [] };
}

function flowProblems(
    flow: Omit<SubPipelineBlock, 'id' | 'version' | 'createdAt' | 'updatedAt'>,
    library: TicketLibrary,
    refs: ProposalContext['refs'],
    selfId: string | null,
): string[] {
    const catalog = catalogWithRefs(library, refs);
    return subPipelineProblems(flow, catalog, selfId).map(
        (problem) =>
            `${problem.code}${problem.nodeId ? ` at ${problem.nodeId}` : ''}${problem.output ? ` (output ${problem.output})` : ''}`,
    );
}

/** The flow a createFlow proposal makes, its map built. */
function newFlowOf(
    proposal: ProposalOf<'createFlow'>,
    library: TicketLibrary,
    refs: ProposalContext['refs'],
) {
    const built = flowGraph(
        newFlowBase(proposal.outputs),
        proposal.ops,
        library,
        refs,
        proposal.inputs.map(({ name }) => name),
    );
    const flow = {
        kind: 'subpipeline' as const,
        name: proposal.name,
        description: proposal.description,
        inputs: proposal.inputs,
        usableAsTool: proposal.usableAsTool,
        toolTimeoutSeconds: proposal.toolTimeoutSeconds,
        outputs: proposal.outputs,
        graph: built.graph,
    };
    return { flow, marks: built.marks };
}

/** The flow an updateFlow proposal leaves, from the flow as it is now. */
function changedFlowOf(
    proposal: ProposalOf<'updateFlow'>,
    current: SubPipelineBlock,
    library: TicketLibrary,
    refs: ProposalContext['refs'],
) {
    const inputs = proposal.inputs ?? current.inputs;
    let graph = current.graph;
    const outputs = proposal.outputs ?? current.outputs;
    // Output nodes for outputs it adds, so its ops can wire to them.
    const missing = outputs.filter(
        (output) =>
            !graph.nodes.some(
                (node) => node.kind === PipelineNodeKind.enum.output && node.output === output.key,
            ),
    );
    if (missing.length > 0) {
        graph = {
            ...graph,
            nodes: [
                ...graph.nodes,
                ...missing.map(
                    (output, index): PipelineNode => ({
                        id: `output-${output.key}`,
                        kind: PipelineNodeKind.enum.output,
                        position: { x: index * 260, y: 900 },
                        output: output.key,
                    }),
                ),
            ],
        };
    }
    const built =
        proposal.ops.length === 0
            ? { graph, marks: { nodes: {}, edges: {} } }
            : flowGraph(
                  graph,
                  proposal.ops,
                  library,
                  refs,
                  inputs.map(({ name }) => name),
              );
    const flow = {
        kind: 'subpipeline' as const,
        name: proposal.name ?? current.name,
        description: proposal.description ?? current.description,
        inputs,
        usableAsTool: proposal.usableAsTool ?? current.usableAsTool,
        toolTimeoutSeconds: current.toolTimeoutSeconds,
        outputs,
        graph: built.graph,
    };
    return { flow, marks: built.marks };
}

/**
 * The settings a `createMcpServer` proposal makes: its own, or a template's with the values it
 * gives (refused with the reason when the template cannot make one).
 */
function mcpProposalSettings(proposal: {
    settings?: McpServerSettings | undefined;
    template?: McpTemplateUse | undefined;
}): McpServerSettings {
    if (proposal.template === undefined) {
        if (proposal.settings === undefined) {
            throw new ProposalRefused(
                'createMcpServer needs settings, or a template ({templateId, values, secretNames}) from list_mcp_templates.',
            );
        }
        return proposal.settings;
    }
    for (const value of Object.values(proposal.template.values)) {
        if (looksLikeSecret(value)) {
            throw new ProposalRefused(
                'A template value looks like a key or a token. Never put secrets in a proposal: the template reads them as worker secrets by name (secretNames).',
            );
        }
    }
    const made = mcpServerFromTemplate(proposal.template);
    if ('settings' in made) return made.settings;
    const problem = made.problem;
    throw new ProposalRefused(
        problem.kind === 'unknownTemplate'
            ? `There is no MCP template ${proposal.template.templateId}; use an id from list_mcp_templates.`
            : problem.kind === 'needsSignIn'
              ? `The template ${proposal.template.templateId} needs a browser sign-in, which Landed does not support yet; use its alternative.`
              : problem.kind === 'missingField'
                ? `The template ${proposal.template.templateId} needs the field ${problem.field} in values.`
                : `The template's server is not valid: ${problem.message}`,
    );
}

/** Plain env values or headers of a server that look like a key or a token. */
function refuseServerSecrets(settings: McpServerSettings): void {
    const literals = [...settings.env, ...settings.headers].flatMap(({ value }) =>
        typeof value === 'string' ? [value] : [],
    );
    literals.push(settings.url, ...settings.args);
    if (literals.some((text) => looksLikeSecret(text))) {
        throw new ProposalRefused(
            'A value looks like a key or a token. Never put secrets in a proposal: read a worker secret by name instead ({"secret": "NAME", "prefix": ""} in an env or header value).',
        );
    }
}

/** How a server is reached, as one line: its command and arguments, or its URL. */
const reachOf = (settings: McpServerSettings): string =>
    settings.transport === 'stdio' ? [settings.command, ...settings.args].join(' ') : settings.url;

/**
 * How an agent's change widens its MCP servers: a server it did not attach, or a filter that
 * lets more tools through (all tools, fewer excluded, more listed).
 */
export function widenedMcpAccess(
    before: Pick<Agent, 'mcpServers'>,
    after: Pick<Agent, 'mcpServers'>,
    servers: readonly (Pick<McpServerItem, 'id' | 'name'> & { readonly worker?: boolean })[],
): string[] {
    const nameOf = (id: string) => servers.find((one) => one.id === id)?.name ?? id;
    const wider: string[] = [];
    for (const next of after.mcpServers) {
        const was = before.mcpServers.find(({ serverId }) => serverId === next.serverId);
        const name = nameOf(next.serverId);
        const what =
            next.mode === 'all'
                ? 'all its tools'
                : next.mode === 'only'
                  ? next.tools.join(', ') || 'no tools'
                  : `all its tools but ${next.tools.join(', ')}`;
        const fromWorker = servers.find((one) => one.id === next.serverId)?.worker === true;
        if (was === undefined) {
            if (next.mode !== 'only' || next.tools.length > 0) {
                wider.push(
                    fromWorker
                        ? `may use ${name}, an MCP server from a worker's own Claude Code config (${what})`
                        : `may use the MCP server ${name} (${what})`,
                );
            }
            continue;
        }
        const more =
            (next.mode === 'all' && was.mode !== 'all') ||
            (next.mode === 'exclude' && was.mode === 'only') ||
            (next.mode === 'exclude' &&
                was.mode === 'exclude' &&
                was.tools.some((tool) => !next.tools.includes(tool))) ||
            (next.mode === 'only' &&
                was.mode === 'only' &&
                next.tools.some((tool) => !was.tools.includes(tool)));
        if (more) wider.push(`may use more of ${name} (${what})`);
    }
    return wider;
}

/** Whether an agent's change widens what it may do: commands, all commands, edits, internet. */
export function widenedAccess(before: Agent, after: Agent): string[] {
    const wider: string[] = [];
    const added = after.commands.filter((one) => !before.commands.includes(one));
    if (added.length > 0) wider.push(`may run ${added.join(', ')}`);
    if (after.commandsMode === 'all' && before.commandsMode !== 'all') {
        wider.push('may run ALL commands, with no guard rails');
    }
    if (after.filesAccess === 'edit' && before.filesAccess !== 'edit') wider.push('may edit files');
    if (after.internet !== 'off' && before.internet === 'off') {
        wider.push(after.internet === 'any' ? 'may reach any site' : 'may reach the internet');
    } else if (after.internet === 'any' && before.internet === 'sites') {
        wider.push('may reach any site');
    } else {
        const sites = after.sites.filter((one) => !before.sites.includes(one));
        if (sites.length > 0 && after.internet !== 'off')
            wider.push(`may reach ${sites.join(', ')}`);
    }
    if (after.subAgents && !before.subAgents) wider.push('may start sub-agents');
    return wider;
}

export class LibraryProposals implements ProposalHandler {
    constructor(private readonly deps: ProposalDeps) {}

    private library(person: Person): Promise<TicketLibrary> {
        return this.deps.library.contentsOf(person.userId, person.workspaceId);
    }

    private async block(person: Person, blockId: string): Promise<Block> {
        const library = await this.library(person);
        const block = library.blocks.find(({ id }) => id === blockId);
        if (block === undefined) {
            throw new ProposalRefused(
                `There is no block or flow ${blockId}; use an id from list_blocks or list_flows.`,
            );
        }
        return block;
    }

    async inspect(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Inspection> {
        const blocked = adminOnly(ctx);
        switch (proposal.kind) {
            case 'createBlock': {
                refuseSecrets(proposal.settings);
                const code = codeOf(proposal.settings);
                return {
                    title: proposal.settings.name,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: blockRows(null, proposal.settings),
                            code: code === null ? null : { ...code, before: null },
                        }),
                        undoNote: 'Undo deletes the block.',
                    }),
                };
            }
            case 'updateBlock': {
                refuseSecrets(proposal.settings);
                const current = await this.block(ctx, proposal.blockId);
                if (current.kind === 'subpipeline') {
                    throw new ProposalRefused('That is a flow: use updateFlow.');
                }
                if (current.kind !== proposal.settings.kind) {
                    throw new ProposalRefused(
                        `A block's kind cannot change (it is ${current.kind}).`,
                    );
                }
                const code = codeOf(proposal.settings);
                const before = codeOf(settingsOf(current));
                return {
                    title: current.name,
                    baseVersion: current.version,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: blockRows(settingsOf(current), proposal.settings),
                            code: code === null ? null : { ...code, before: before?.text ?? null },
                        }),
                    }),
                };
            }
            case 'deleteBlock': {
                const current = await this.block(ctx, proposal.blockId);
                return {
                    title: current.name,
                    meta: meta({
                        blocked,
                        confirm: DELETE_WARNING,
                        preview: preview({
                            notes: [
                                `Deletes the ${current.kind === 'subpipeline' ? 'flow' : 'block'} ${current.name}.`,
                            ],
                        }),
                        undoNote: 'Undo makes it again as a new copy (with a new id).',
                    }),
                };
            }
            case 'createFlow': {
                const library = await this.library(ctx);
                const { flow, marks } = newFlowOf(proposal, library, ctx.refs);
                const problems = flowProblems(flow, library, ctx.refs, null);
                if (problems.length > 0) {
                    throw new ProposalRefused(
                        `The flow would not be valid: ${problems.join('; ')}. Wire Input to the first block and every block on to an Output node (output-<key>).`,
                    );
                }
                return {
                    title: proposal.name,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(
                                row('Name', null, proposal.name),
                                row(
                                    'Inputs',
                                    null,
                                    proposal.inputs.map(({ name }) => name),
                                ),
                                row(
                                    'Outputs',
                                    null,
                                    proposal.outputs.map(({ label }) => label),
                                ),
                            ),
                            graph: { graph: flow.graph, marks },
                        }),
                        undoNote: 'Undo deletes the flow.',
                    }),
                };
            }
            case 'updateFlow': {
                const current = await this.block(ctx, proposal.blockId);
                if (current.kind !== 'subpipeline') {
                    throw new ProposalRefused('That is not a flow: use updateBlock.');
                }
                const library = await this.library(ctx);
                const { flow, marks } = changedFlowOf(proposal, current, library, ctx.refs);
                const problems = flowProblems(flow, library, ctx.refs, current.id);
                if (problems.length > 0) {
                    throw new ProposalRefused(
                        `The flow would not be valid: ${problems.join('; ')}.`,
                    );
                }
                return {
                    title: current.name,
                    baseVersion: current.version,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(
                                row('Name', current.name, flow.name),
                                row('When to use it', current.description, flow.description),
                                row(
                                    'Inputs',
                                    current.inputs.map(({ name }) => name),
                                    flow.inputs.map(({ name }) => name),
                                ),
                                row(
                                    'Outputs',
                                    current.outputs.map(({ label }) => label),
                                    flow.outputs.map(({ label }) => label),
                                ),
                            ),
                            graph: { graph: flow.graph, marks },
                        }),
                    }),
                };
            }
            case 'createInstruction':
                return {
                    title: proposal.name,
                    meta: meta({
                        blocked,
                        preview: preview({
                            code: { language: 'markdown', text: proposal.body, before: null },
                        }),
                        undoNote: 'Undo deletes the instruction.',
                    }),
                };
            case 'updateInstruction': {
                const current = await this.deps.getInstruction.execute({
                    userId: ctx.userId,
                    workspaceId: ctx.workspaceId,
                    instructionId: proposal.instructionId,
                });
                return {
                    title: current.name,
                    baseVersion: current.version,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(row('Name', current.name, proposal.name ?? current.name)),
                            code: {
                                language: 'markdown',
                                text: proposal.body,
                                before: current.body,
                            },
                        }),
                    }),
                };
            }
            case 'deleteInstruction': {
                const current = await this.deps.getInstruction.execute({
                    userId: ctx.userId,
                    workspaceId: ctx.workspaceId,
                    instructionId: proposal.instructionId,
                });
                return {
                    title: current.name,
                    meta: meta({
                        blocked,
                        confirm: DELETE_WARNING,
                        preview: preview({ notes: [`Deletes the instruction ${current.name}.`] }),
                        undoNote: 'Undo makes it again as a new copy.',
                    }),
                };
            }
            case 'createMemory': {
                const project = await this.memoryProject(ctx, proposal);
                const approved = proposal.status === 'approved';
                const directly = project?.agentMemories === 'saveDirectly';
                return {
                    title: proposal.name,
                    meta: meta({
                        blocked:
                            approved && !ctx.admin
                                ? 'Only an Owner or an Admin approves a memory; propose a draft.'
                                : null,
                        safe: !approved,
                        preview: preview({
                            fields: rows(
                                row('Name', null, proposal.name),
                                row('Description', null, proposal.description),
                                row('Scope', null, proposal.scope.kind),
                                row(
                                    'Status',
                                    null,
                                    approved || (directly && !ctx.admin) ? 'approved' : 'draft',
                                ),
                            ),
                            code: { language: 'markdown', text: proposal.body, before: null },
                            notes:
                                !approved && !ctx.admin
                                    ? [
                                          directly
                                              ? 'The project saves memories directly: it is approved at once.'
                                              : 'Saved as a draft for an Owner or an Admin to approve.',
                                      ]
                                    : [],
                        }),
                        undoable: ctx.admin,
                        undoNote: ctx.admin
                            ? 'Undo deletes the memory.'
                            : 'Only an Owner or an Admin can discard it once saved.',
                    }),
                };
            }
            case 'updateMemory': {
                const current = await this.deps.getMemory.execute({
                    userId: ctx.userId,
                    workspaceId: ctx.workspaceId,
                    memoryId: proposal.memoryId,
                });
                return {
                    title: current.name,
                    baseVersion: current.version,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(
                                row(
                                    'Description',
                                    current.description,
                                    proposal.description ?? current.description,
                                ),
                            ),
                            code:
                                proposal.body === undefined
                                    ? null
                                    : {
                                          language: 'markdown',
                                          text: proposal.body,
                                          before: current.body,
                                      },
                        }),
                    }),
                };
            }
            case 'archiveMemory': {
                const current = await this.deps.getMemory.execute({
                    userId: ctx.userId,
                    workspaceId: ctx.workspaceId,
                    memoryId: proposal.memoryId,
                });
                return {
                    title: current.name,
                    meta: meta({
                        blocked,
                        preview: preview({
                            fields: rows(row('Status', current.status, 'outdated')),
                            notes: ['Outdated memories are hidden from agents.'],
                        }),
                    }),
                };
            }
            case 'createPage':
                return {
                    title: proposal.pageTitle,
                    meta: meta({
                        preview: preview({
                            code: { language: 'plain', text: proposal.html, before: null },
                            notes: [
                                'A new page waits for an Owner or an Admin in Inbox → Approvals before others see it.',
                            ],
                        }),
                        undoable: false,
                        undoNote: 'Pages cannot be deleted from Landed yet.',
                    }),
                };
            case 'createMcpServer': {
                const settings = mcpProposalSettings(proposal);
                refuseServerSecrets(settings);
                const template = mcpTemplateOf(settings.templateId);
                const secrets = [...settings.env, ...settings.headers].flatMap(({ value }) =>
                    typeof value === 'string' ? [] : [value.secret],
                );
                return {
                    title: settings.name,
                    meta: meta({
                        blocked,
                        confirm: `This adds an MCP server that ${settings.transport === 'stdio' ? 'runs' : 'calls'} ${reachOf(settings)} on the workers of agents that attach it${secrets.length > 0 ? `, with the worker secrets ${secrets.join(', ')}` : ''}.`,
                        preview: preview({
                            fields: rows(
                                row('Name', null, settings.name),
                                row('What it is for', null, settings.description),
                                row('Transport', null, settings.transport),
                                row('Runs / reaches', null, reachOf(settings)),
                                row('Secrets read', null, secrets),
                                row('Read-only tools', null, settings.readOnlyTools),
                                row('From template', null, template?.name ?? ''),
                            ),
                            code: {
                                language: 'json',
                                text: JSON.stringify(settings, null, 2),
                                before: null,
                            },
                            notes: [
                                'No agent uses it until one attaches it. Test connection on its page lists its tools.',
                                ...(secrets.length > 0
                                    ? [
                                          `Set on the worker: ${secrets.map((name) => `landed secret set ${name}`).join(' · ')}`,
                                      ]
                                    : []),
                                ...(template !== undefined && template.prerequisites.length > 0
                                    ? [
                                          `The worker needs ${template.prerequisites.map((id) => MCP_PREREQUISITES[id].label).join(', ')}.`,
                                      ]
                                    : []),
                            ],
                        }),
                        undoNote: 'Undo deletes the server.',
                    }),
                };
            }
            case 'updateAgent': {
                const current = await this.agent(ctx, proposal.agentId);
                const next = { ...current, ...proposal.changes } as Agent;
                UpdateAgentInput.parse({ ...next, version: current.version });
                const library = await this.library(ctx);
                const servers = [
                    ...library.mcpServers,
                    ...library.workerMcpServers.map((one) => ({ ...one, worker: true })),
                ];
                const unknown = next.mcpServers.filter(
                    ({ serverId }) => !servers.some(({ id }) => id === serverId),
                );
                if (unknown.length > 0) {
                    throw new ProposalRefused(
                        `There is no MCP server ${unknown.map(({ serverId }) => serverId).join(', ')}; use an id from list_mcp_servers.`,
                    );
                }
                const turnedOff = library.workerMcpServers.filter(
                    (one) =>
                        !one.enabled &&
                        next.mcpServers.some(({ serverId }) => serverId === one.id) &&
                        !current.mcpServers.some(({ serverId }) => serverId === one.id),
                );
                if (turnedOff.length > 0) {
                    throw new ProposalRefused(
                        `${turnedOff.map(({ name }) => name).join(', ')} is not enabled for agents: an Owner or an Admin turns it on in MCP servers › From workers first.`,
                    );
                }
                const wider = [
                    ...widenedAccess(current, next),
                    ...widenedMcpAccess(current, next, servers),
                ];
                const changed = Object.keys(proposal.changes) as (keyof typeof proposal.changes)[];
                return {
                    title: current.name,
                    baseVersion: current.version,
                    meta: meta({
                        blocked,
                        confirm:
                            wider.length > 0
                                ? `This widens what ${current.name} may do: it ${wider.join('; ')}.`
                                : null,
                        preview: preview({
                            fields: rows(
                                ...changed
                                    .filter((key) => key !== 'instructions')
                                    .map((key) => row(key, current[key], next[key])),
                            ),
                            code:
                                proposal.changes.instructions === undefined
                                    ? null
                                    : {
                                          language: 'markdown',
                                          text: proposal.changes.instructions,
                                          before: current.instructions,
                                      },
                        }),
                    }),
                };
            }
            default:
                throw new ProposalRefused(`${proposal.kind} is not a library proposal.`);
        }
    }

    private async agent(person: Person, agentId: string): Promise<Agent> {
        const library = await this.library(person);
        const agent = library.agents.find(({ id }) => id === agentId);
        if (agent === undefined) {
            throw new ProposalRefused(`There is no agent ${agentId}; use an id from list_agents.`);
        }
        return agent;
    }

    private async memoryProject(person: Person, proposal: ProposalOf<'createMemory'>) {
        if (proposal.scope.kind !== 'project') return null;
        return this.deps.projects.get(person.userId, person.workspaceId, proposal.scope.projectId);
    }

    async apply(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Applied> {
        const who = { userId: ctx.userId, workspaceId: ctx.workspaceId };
        switch (proposal.kind) {
            case 'createBlock': {
                refuseSecrets(proposal.settings);
                const made = await this.deps.createBlock.execute({
                    ...who,
                    block: BlockSettings.parse(proposal.settings),
                });
                return {
                    result: made_(made.id, made.name),
                    undo: { type: 'deleteBlock', blockId: made.id },
                };
            }
            case 'updateBlock': {
                refuseSecrets(proposal.settings);
                const current = await this.block(ctx, proposal.blockId);
                const saved = await this.deps.updateBlock.execute({
                    ...who,
                    blockId: current.id,
                    block: UpdateBlockInput.parse({
                        ...proposal.settings,
                        version: current.version,
                    }),
                });
                return {
                    result: made_(saved.id, saved.name),
                    undo: {
                        type: 'restoreBlock',
                        blockId: current.id,
                        settings: settingsOf(current),
                        version: saved.version,
                    },
                };
            }
            case 'deleteBlock': {
                const current = await this.block(ctx, proposal.blockId);
                await this.deps.deleteBlock.execute({ ...who, blockId: current.id });
                return {
                    result: null,
                    undo: { type: 'remakeBlock', settings: settingsOf(current) },
                };
            }
            case 'createFlow': {
                const library = await this.library(ctx);
                const { flow } = newFlowOf(proposal, library, ctx.refs);
                const made = await this.deps.createBlock.execute({
                    ...who,
                    block: BlockSettings.parse(flow),
                });
                return {
                    result: made_(made.id, made.name),
                    undo: { type: 'deleteBlock', blockId: made.id },
                };
            }
            case 'updateFlow': {
                const current = await this.block(ctx, proposal.blockId);
                if (current.kind !== 'subpipeline')
                    throw new ProposalRefused('That is not a flow.');
                const library = await this.library(ctx);
                const { flow } = changedFlowOf(proposal, current, library, ctx.refs);
                const saved = await this.deps.updateBlock.execute({
                    ...who,
                    blockId: current.id,
                    block: UpdateBlockInput.parse({ ...flow, version: current.version }),
                });
                return {
                    result: made_(saved.id, saved.name),
                    undo: {
                        type: 'restoreBlock',
                        blockId: current.id,
                        settings: settingsOf(current),
                        version: saved.version,
                    },
                };
            }
            case 'createInstruction': {
                const made = await this.deps.createInstruction.execute({
                    ...who,
                    instruction: { name: proposal.name, body: proposal.body },
                });
                return {
                    result: made_(made.id, made.name),
                    undo: { type: 'deleteInstruction', instructionId: made.id },
                };
            }
            case 'updateInstruction': {
                const current = await this.deps.getInstruction.execute({
                    ...who,
                    instructionId: proposal.instructionId,
                });
                const saved = await this.deps.updateInstruction.execute({
                    ...who,
                    instructionId: current.id,
                    instruction: {
                        name: proposal.name ?? current.name,
                        body: proposal.body,
                        version: current.version,
                    },
                });
                return {
                    result: made_(saved.id, saved.name),
                    undo: {
                        type: 'restoreInstruction',
                        instructionId: current.id,
                        name: current.name,
                        body: current.body,
                        version: saved.version,
                    },
                };
            }
            case 'deleteInstruction': {
                const current = await this.deps.getInstruction.execute({
                    ...who,
                    instructionId: proposal.instructionId,
                });
                await this.deps.deleteInstruction.execute({ ...who, instructionId: current.id });
                return {
                    result: null,
                    undo: { type: 'remakeInstruction', name: current.name, body: current.body },
                };
            }
            case 'createMemory': {
                if (ctx.admin) {
                    const made = await this.deps.createMemory.execute({
                        ...who,
                        memory: CreateMemoryInput.parse({
                            name: proposal.name,
                            description: proposal.description,
                            body: proposal.body,
                            scope: proposal.scope,
                            status: proposal.status,
                        }),
                    });
                    return {
                        result: made_(made.id, made.name),
                        undo: { type: 'deleteMemory', memoryId: made.id },
                    };
                }
                if (proposal.status === 'approved') {
                    throw new ProposalRefused('Only an Owner or an Admin approves a memory.');
                }
                // A Member's memory is a draft, as an agent's or a chat's is; the project's
                // "Save directly" approves it.
                const project = await this.memoryProject(ctx, proposal);
                if (proposal.scope.kind === 'repository') {
                    throw new ProposalRefused(
                        'A Member saves memories to the workspace or a project only.',
                    );
                }
                const saved = await this.deps.memories.save(
                    {
                        workspaceId: ctx.workspaceId,
                        projectId: project?.id ?? null,
                        repoKeys: [],
                    },
                    {
                        name: proposal.name,
                        description: proposal.description,
                        body: proposal.body,
                        scope: project === null ? 'workspace' : 'project',
                    },
                    {
                        agentName: `Ask AI for ${ctx.name}`,
                        nodeTitle: 'Ask AI',
                        ticketId: null,
                        ticketKey: null,
                        run: 1,
                    },
                    project?.agentMemories === 'saveDirectly',
                );
                if ('error' in saved) throw new ProposalRefused(saved.error);
                return { result: made_(saved.memory.id, saved.memory.entry.name), undo: null };
            }
            case 'updateMemory': {
                const current = await this.deps.getMemory.execute({
                    ...who,
                    memoryId: proposal.memoryId,
                });
                const saved = await this.deps.updateMemory.execute({
                    ...who,
                    memoryId: current.id,
                    memory: {
                        name: current.name,
                        description: proposal.description ?? current.description,
                        body: proposal.body ?? current.body,
                        scope: current.scope,
                        version: current.version,
                    },
                });
                return {
                    result: made_(saved.id, saved.name),
                    undo: {
                        type: 'restoreMemory',
                        memoryId: current.id,
                        description: current.description,
                        body: current.body,
                        version: saved.version,
                    },
                };
            }
            case 'archiveMemory': {
                const current = await this.deps.getMemory.execute({
                    ...who,
                    memoryId: proposal.memoryId,
                });
                const saved = await this.deps.setMemoryStatus.execute({
                    ...who,
                    memoryId: current.id,
                    change: { status: 'outdated', version: current.version },
                });
                return {
                    result: made_(saved.id, saved.name),
                    undo: {
                        type: 'memoryStatus',
                        memoryId: current.id,
                        status: current.status,
                        version: saved.version,
                    },
                };
            }
            case 'createPage': {
                const page = await this.deps.addPage.execute({
                    ...who,
                    input: AddPageInput.parse({
                        source: { kind: 'landed', title: proposal.pageTitle, html: proposal.html },
                        placements: {
                            onWorker: false,
                            projectIds: proposal.projectIds,
                            workspace: false,
                            navLabel: '',
                            navIcon: null,
                        },
                    }),
                });
                if (proposal.pageJson.trim() !== '') {
                    await this.deps.updatePageContent.execute({
                        ...who,
                        pageId: page.id,
                        content: { html: proposal.html, pageJson: proposal.pageJson },
                    });
                }
                return { result: made_(page.id, page.title), undo: null };
            }
            case 'createMcpServer': {
                const settings = mcpProposalSettings(proposal);
                refuseServerSecrets(settings);
                const made = await this.deps.createMcpServer.execute({
                    ...who,
                    server: McpServerSettings.parse(settings),
                });
                return {
                    result: made_(made.id, made.name),
                    undo: { type: 'deleteMcpServer', serverId: made.id },
                };
            }
            case 'updateAgent': {
                const current = await this.agent(ctx, proposal.agentId);
                const saved = await this.deps.updateAgent.execute({
                    ...who,
                    agentId: current.id,
                    agent: UpdateAgentInput.parse({
                        ...current,
                        ...proposal.changes,
                        version: current.version,
                    }),
                });
                return {
                    result: made_(saved.id, saved.name),
                    undo: { type: 'restoreAgent', agent: current, version: saved.version },
                };
            }
            default:
                throw new ProposalRefused(`${proposal.kind} is not a library proposal.`);
        }
    }

    async undo(person: Person, _proposal: ChatSuggestion, record: UndoRecord): Promise<void> {
        const who = { userId: person.userId, workspaceId: person.workspaceId };
        const text = (key: string) => String(record[key] ?? '');
        const version = Number(record['version'] ?? 0);
        switch (record.type) {
            case 'deleteBlock':
                await this.deps.deleteBlock.execute({ ...who, blockId: text('blockId') });
                return;
            case 'restoreBlock': {
                const current = await this.block(person, text('blockId'));
                if (current.version !== version) throw changedSince();
                await this.deps.updateBlock.execute({
                    ...who,
                    blockId: current.id,
                    block: UpdateBlockInput.parse({
                        ...(record['settings'] as object),
                        version: current.version,
                    }),
                });
                return;
            }
            case 'remakeBlock':
                await this.deps.createBlock.execute({
                    ...who,
                    block: BlockSettings.parse(record['settings']),
                });
                return;
            case 'deleteMcpServer':
                await this.deps.deleteMcpServer.execute({ ...who, serverId: text('serverId') });
                return;
            case 'deleteInstruction':
                await this.deps.deleteInstruction.execute({
                    ...who,
                    instructionId: text('instructionId'),
                });
                return;
            case 'restoreInstruction': {
                const current = await this.deps.getInstruction.execute({
                    ...who,
                    instructionId: text('instructionId'),
                });
                if (current.version !== version) throw changedSince();
                await this.deps.updateInstruction.execute({
                    ...who,
                    instructionId: current.id,
                    instruction: { name: text('name'), body: text('body'), version },
                });
                return;
            }
            case 'remakeInstruction':
                await this.deps.createInstruction.execute({
                    ...who,
                    instruction: { name: text('name'), body: text('body') },
                });
                return;
            case 'deleteMemory':
                await this.deps.deleteMemory.execute({ ...who, memoryId: text('memoryId') });
                return;
            case 'restoreMemory': {
                const current = await this.deps.getMemory.execute({
                    ...who,
                    memoryId: text('memoryId'),
                });
                if (current.version !== version) throw changedSince();
                await this.deps.updateMemory.execute({
                    ...who,
                    memoryId: current.id,
                    memory: {
                        name: current.name,
                        description: text('description'),
                        body: text('body'),
                        scope: current.scope,
                        version,
                    },
                });
                return;
            }
            case 'memoryStatus': {
                const current = await this.deps.getMemory.execute({
                    ...who,
                    memoryId: text('memoryId'),
                });
                if (current.version !== version) throw changedSince();
                await this.deps.setMemoryStatus.execute({
                    ...who,
                    memoryId: current.id,
                    change: {
                        status: text('status') as 'approved' | 'draft' | 'outdated',
                        version,
                    },
                });
                return;
            }
            case 'restoreAgent': {
                const before = record['agent'] as Agent;
                const current = await this.agent(person, before.id);
                if (current.version !== version) throw changedSince();
                await this.deps.updateAgent.execute({
                    ...who,
                    agentId: before.id,
                    agent: UpdateAgentInput.parse({ ...before, version }),
                });
                return;
            }
            default:
                throw new ProposalRefused('This change cannot be undone.');
        }
    }
}

const made_ = (itemId: string, name: string) => ({
    place: 'landed' as const,
    itemId,
    name,
    repositoryId: null,
    workerId: null,
    path: null,
    prUrl: null,
    openedInEditor: false,
});

export const changedSince = () =>
    new ProposalRefused('It changed since it was applied: Undo would overwrite that change.');
