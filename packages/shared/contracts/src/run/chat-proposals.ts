import { z } from 'zod';
import { AgentSettings } from '../library/agent.schema';
import {
    BlockInput,
    BlockSettings,
    DEFAULT_SUBPIPELINE_TOOL_SECONDS,
    MAX_BLOCK_DESCRIPTION_LENGTH,
    MAX_BLOCK_LIST_LENGTH,
    MAX_BLOCK_NAME_LENGTH,
    MAX_SUBPIPELINE_TOOL_SECONDS,
    SubPipelineOutput,
} from '../library/block.schema';
import { InstructionName, MAX_INSTRUCTION_BODY_LENGTH } from '../library/instruction.schema';
import { McpServerSettings } from '../library/mcp-server.schema';
import { McpTemplateUse } from '../library/mcp-templates';
import {
    MAX_MEMORY_BODY_LENGTH,
    MAX_MEMORY_DESCRIPTION_LENGTH,
    MemoryName,
    MemoryScope,
} from '../library/memory.schema';
import {
    MAX_PIPELINE_DESCRIPTION_LENGTH,
    PipelineColor,
    PipelineGraph,
    PipelineId,
    PipelineName,
    RunNodeId,
} from '../pipeline/pipeline.schema';
import {
    AgentMemoriesMode,
    MAX_PROJECT_DESCRIPTION_LENGTH,
    ProjectId,
    ProjectName,
    TicketBudgetUsd,
    TicketType,
    TicketTypeName,
} from '../project/project.schema';
import { RepositoryKey } from '../project/repository.schema';
import { MAX_SKILL_TEXT_LENGTH } from '../library/skill.schema';
import { MAX_PAGE_BYTES } from '../worker/page.schema';
import { WorkerId } from '../worker/worker.schema';
import { ActOnInboxItemInput, AnswerInboxItemInput } from './inbox.schema';
import {
    ChatItemRef,
    MAX_PIPELINE_CHANGE_OPS,
    PipelineChangeOp,
    type ChangeMark,
} from './pipeline-change';
import {
    MAX_AGENT_NOTE_BODY_LENGTH,
    MAX_AGENT_NOTE_TITLE_LENGTH,
    MAX_RERUN_NOTE_LENGTH,
    MAX_TICKET_DESCRIPTION_LENGTH,
    RerunMode,
    TicketLabel,
    TicketPriority,
    TicketTitle,
} from './ticket.schema';

// "Ask AI" manages the workspace through proposals: every change is a typed proposal (a
// `ChatSuggestion` of one of these kinds besides the original ones) that the person applies.
// The API checks a proposal when Claude makes it (`POST …/chat/proposals/check`, as the person:
// what the card shows, whether the person may apply it, whether it needs an extra confirm, is
// small and safe, can be undone) and applies it with the same use cases the UI uses, as the
// person (`POST …/messages/:messageId/apply`), keeping what Undo needs to put things back
// (`POST …/messages/:messageId/undo`). An answer's proposals form a change set: "Apply all"
// applies them in order and stops at the first that fails, undoing the ones it applied before.
// A proposal never has its own `title` field: the stored suggestion's `title` is its card's.
// There is never a proposal about secrets or their values, worker tokens, members and roles,
// deleting the workspace, or billing.

const reason = z.string().trim().max(1_000).default('');
const ref = ChatItemRef.nullable().default(null);

/** A worker block's settings (HTTP, script, MCP); flows have their own kinds. */
const WorkerBlockSettings = BlockSettings.refine((block) => block.kind !== 'subpipeline', {
    params: { reason: 'useFlowKinds' },
});

/** A Landed agent's settings a proposal may change; its name, rules and checks stay. */
export const AgentSettingsChange = AgentSettings.pick({
    description: true,
    model: true,
    instructions: true,
    filesAccess: true,
    commands: true,
    commandsMode: true,
    internet: true,
    sites: true,
    subAgents: true,
    tools: true,
    skills: true,
    useRepositorySkills: true,
    instructionRefs: true,
    mcpServers: true,
    maxTurns: true,
    maxSpendUsd: true,
    maxMinutes: true,
    checkTries: true,
})
    .extend({
        // Without their defaults: a field left out stays as it is.
        commandsMode: AgentSettings.shape.commandsMode.unwrap(),
        instructionRefs: AgentSettings.shape.instructionRefs.unwrap(),
        mcpServers: AgentSettings.shape.mcpServers.unwrap(),
        maxMinutes: AgentSettings.shape.maxMinutes.unwrap(),
        checkTries: AgentSettings.shape.checkTries.unwrap(),
    })
    .partial();
export type AgentSettingsChange = z.infer<typeof AgentSettingsChange>;

const flowShape = {
    name: z.string().trim().min(1).max(MAX_BLOCK_NAME_LENGTH),
    description: z.string().trim().max(MAX_BLOCK_DESCRIPTION_LENGTH),
    inputs: z.array(BlockInput).max(MAX_BLOCK_LIST_LENGTH),
    outputs: z.array(SubPipelineOutput).min(1).max(MAX_BLOCK_LIST_LENGTH),
    usableAsTool: z.boolean(),
    toolTimeoutSeconds: z.number().int().min(1).max(MAX_SUBPIPELINE_TOOL_SECONDS),
};

/** The kinds Ask AI proposes besides the original suggestions. */
export const ProposalKind = z.enum([
    // Library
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
    'updateMachineItem',
    // Tickets
    'createTicket',
    'startTicket',
    'stopTicket',
    'rerunStep',
    'answerInbox',
    'actOnInbox',
    'updateTicket',
    'agentNote',
    'pinAgents',
    // Project
    'updateProject',
    'createPipeline',
    'renamePipeline',
    'setDefaultPipeline',
    'deletePipeline',
]);
export type ProposalKind = z.infer<typeof ProposalKind>;

const K = ProposalKind.enum;

/** Each proposal kind's fields, as Claude passes them to `suggest_change`. */
export const PROPOSAL_INPUTS = [
    z.object({
        kind: z.literal(K.createBlock),
        /** Every setting of the new block (`kind` http, script or mcp). */
        settings: WorkerBlockSettings,
        ref,
        reason,
    }),
    z.object({
        kind: z.literal(K.updateBlock),
        blockId: z.uuid(),
        /** Every setting, as get_block shows them (its kind stays). */
        settings: WorkerBlockSettings,
        reason,
    }),
    z.object({ kind: z.literal(K.deleteBlock), blockId: z.uuid(), reason }),
    z.object({
        kind: z.literal(K.createFlow),
        ...flowShape,
        usableAsTool: z.boolean().default(false),
        toolTimeoutSeconds: flowShape.toolTimeoutSeconds.default(DEFAULT_SUBPIPELINE_TOOL_SECONDS),
        inputs: flowShape.inputs.default([]),
        description: flowShape.description.default(''),
        /** Its map, built from an Input node and one Output node per output (`output-<key>`). */
        ops: z.array(PipelineChangeOp).max(MAX_PIPELINE_CHANGE_OPS).default([]),
        ref,
        reason,
    }),
    z.object({
        kind: z.literal(K.updateFlow),
        blockId: z.uuid(),
        name: flowShape.name.optional(),
        description: flowShape.description.optional(),
        inputs: flowShape.inputs.optional(),
        outputs: flowShape.outputs.optional(),
        usableAsTool: z.boolean().optional(),
        /** Changes to its map, against the map as it is now. */
        ops: z.array(PipelineChangeOp).max(MAX_PIPELINE_CHANGE_OPS).default([]),
        reason,
    }),
    z.object({
        kind: z.literal(K.createMcpServer),
        /**
         * Every setting of the new MCP server; env values and headers read worker secrets by
         * name (`{"secret": "NAME", "prefix": ""}`), never a literal key. Left out when
         * `template` says it.
         */
        settings: McpServerSettings.optional(),
        /** A ready-made server (`list_mcp_templates`) and its field values; fills the rest. */
        template: McpTemplateUse.optional(),
        ref,
        reason,
    }),
    z.object({
        kind: z.literal(K.createInstruction),
        name: InstructionName,
        body: z.string().max(MAX_INSTRUCTION_BODY_LENGTH),
        ref,
        reason,
    }),
    z.object({
        kind: z.literal(K.updateInstruction),
        instructionId: z.uuid(),
        name: InstructionName.optional(),
        body: z.string().max(MAX_INSTRUCTION_BODY_LENGTH),
        reason,
    }),
    z.object({ kind: z.literal(K.deleteInstruction), instructionId: z.uuid(), reason }),
    z.object({
        kind: z.literal(K.createMemory),
        name: MemoryName,
        description: z.string().trim().min(1).max(MAX_MEMORY_DESCRIPTION_LENGTH),
        body: z.string().max(MAX_MEMORY_BODY_LENGTH),
        scope: MemoryScope,
        /** A draft waits for an Owner or an Admin; approved needs one to apply it. */
        status: z.enum(['draft', 'approved']).default('draft'),
        reason,
    }),
    z.object({
        kind: z.literal(K.updateMemory),
        memoryId: z.uuid(),
        description: z.string().trim().min(1).max(MAX_MEMORY_DESCRIPTION_LENGTH).optional(),
        body: z.string().max(MAX_MEMORY_BODY_LENGTH).optional(),
        reason,
    }),
    z.object({ kind: z.literal(K.archiveMemory), memoryId: z.uuid(), reason }),
    z.object({
        kind: z.literal(K.createPage),
        pageTitle: z.string().trim().min(1).max(120),
        /** index.html. */
        html: z.string().min(1).max(MAX_PAGE_BYTES),
        /** page.json's text (title, description, icon, permissions); empty for none. */
        pageJson: z.string().max(20_000).default(''),
        /** Projects whose navigation shows it. */
        projectIds: z.array(ProjectId).max(20).default([]),
        reason,
    }),
    z.object({
        /**
         * An existing skill's SKILL.md or agent file in `~/.claude` on a worker's machine,
         * replaced by `text` (the whole new file). Applied by a `writeGlobal` job on that worker
         * that writes only this file (a skill's other files stay); the card shows the diff.
         */
        kind: z.literal(K.updateMachineItem),
        itemKind: z.enum(['skill', 'agent']).default('skill'),
        /** The skill's folder or the agent file's name (without `.md`), as list_* shows it. */
        name: z.string().trim().min(1).max(100),
        workerId: WorkerId,
        /** The whole new file: SKILL.md with its frontmatter, or the agent file. */
        text: z.string().min(1).max(MAX_SKILL_TEXT_LENGTH),
        reason,
    }),
    z.object({
        kind: z.literal(K.updateAgent),
        agentId: z.uuid(),
        /** Only the settings that change. */
        changes: AgentSettingsChange,
        reason,
    }),
    z.object({
        kind: z.literal(K.createTicket),
        projectId: ProjectId,
        ticketTitle: TicketTitle,
        description: z.string().trim().max(MAX_TICKET_DESCRIPTION_LENGTH).default(''),
        type: TicketTypeName.nullable().default(null),
        labels: z.array(TicketLabel).max(20).default([]),
        priority: TicketPriority.nullable().default(null),
        /** Repository keys; null for the project's default repositories. */
        repos: z.array(RepositoryKey).max(10).nullable().default(null),
        /** One of the project's pipelines; null for its pick rules or default. */
        pipelineId: PipelineId.nullable().default(null),
        memoryIds: z.array(z.uuid()).max(20).default([]),
        /** A sub-ticket of the project's ticket with this number. */
        parentNumber: z.number().int().positive().nullable().default(null),
        /** Start it at once (it costs money); a draft otherwise. */
        start: z.boolean().default(false),
        pinAgents: z.boolean().default(false),
        ref,
        reason,
    }),
    z.object({ kind: z.literal(K.startTicket), ticketId: z.uuid(), reason }),
    z.object({ kind: z.literal(K.stopTicket), ticketId: z.uuid(), reason }),
    z.object({
        kind: z.literal(K.rerunStep),
        ticketId: z.uuid(),
        /** Null: restart the step it is at; else run from this block of its run. */
        nodeId: RunNodeId.nullable().default(null),
        mode: RerunMode.default('fresh'),
        note: z.string().trim().max(MAX_RERUN_NOTE_LENGTH).default(''),
        reason,
    }),
    z.object({
        kind: z.literal(K.answerInbox),
        itemId: z.uuid(),
        answer: AnswerInboxItemInput,
        reason,
    }),
    z.object({ kind: z.literal(K.actOnInbox), itemId: z.uuid(), act: ActOnInboxItemInput, reason }),
    z.object({
        kind: z.literal(K.updateTicket),
        ticketId: z.uuid(),
        newTitle: TicketTitle.optional(),
        type: TicketTypeName.nullable().optional(),
        priority: TicketPriority.nullable().optional(),
        labels: z
            .object({
                add: z.array(TicketLabel).max(20).default([]),
                remove: z.array(TicketLabel).max(20).default([]),
            })
            .optional(),
        reason,
    }),
    z.object({
        kind: z.literal(K.agentNote),
        ticketId: z.uuid(),
        section: z.string().trim().min(1).max(MAX_AGENT_NOTE_TITLE_LENGTH),
        body: z.string().max(MAX_AGENT_NOTE_BODY_LENGTH),
        reason,
    }),
    z.object({ kind: z.literal(K.pinAgents), ticketId: z.uuid(), pinAgents: z.boolean(), reason }),
    z.object({
        kind: z.literal(K.updateProject),
        projectId: ProjectId,
        name: ProjectName.optional(),
        description: z.string().trim().max(MAX_PROJECT_DESCRIPTION_LENGTH).optional(),
        ticketTypes: z
            .object({
                add: z
                    .array(TicketType.extend({ color: TicketType.shape.color.default(null) }))
                    .max(20)
                    .default([]),
                rename: z
                    .array(z.object({ from: TicketTypeName, to: TicketTypeName }))
                    .max(20)
                    .default([]),
                remove: z.array(TicketTypeName).max(20).default([]),
            })
            .optional(),
        agentMemories: AgentMemoriesMode.optional(),
        maxSpendPerTicketUsd: TicketBudgetUsd.nullable().optional(),
        /** Workspace repositories by key: attached (appended) or detached. */
        repositories: z
            .object({
                attach: z.array(RepositoryKey).max(10).default([]),
                detach: z.array(RepositoryKey).max(10).default([]),
            })
            .optional(),
        reason,
    }),
    z.object({
        kind: z.literal(K.createPipeline),
        projectId: ProjectId,
        name: PipelineName,
        description: z.string().trim().max(MAX_PIPELINE_DESCRIPTION_LENGTH).default(''),
        color: PipelineColor.default('blue'),
        /** Duplicate this pipeline of the project; null for an empty map. */
        copyOf: PipelineId.nullable().default(null),
        /** Make it the project's default once made. */
        makeDefault: z.boolean().default(false),
        ref,
        reason,
    }),
    z.object({
        kind: z.literal(K.renamePipeline),
        projectId: ProjectId,
        pipelineId: PipelineId,
        name: PipelineName,
        description: z.string().trim().max(MAX_PIPELINE_DESCRIPTION_LENGTH).optional(),
        reason,
    }),
    z.object({
        kind: z.literal(K.setDefaultPipeline),
        projectId: ProjectId,
        pipelineId: PipelineId,
        reason,
    }),
    z.object({
        kind: z.literal(K.deletePipeline),
        projectId: ProjectId,
        pipelineId: PipelineId,
        reason,
    }),
] as const;

/** One labelled value of a proposal's before/after table. */
export const ProposalField = z.object({
    label: z.string().max(120),
    /** As a person reads it; null when there was none (a new item). */
    before: z.string().max(4_000).nullable(),
    after: z.string().max(4_000).nullable(),
});
export type ProposalField = z.infer<typeof ProposalField>;

/**
 * What a proposal's card previews: the fields that change, before and after; code (a script, a
 * page's HTML, an instruction's text) shown read only; a map (a flow's or a pipeline's) with
 * what is new or changed marked.
 */
export const ProposalPreview = z.object({
    fields: z.array(ProposalField).max(40).default([]),
    code: z
        .object({
            language: z.string().max(20),
            text: z.string().max(200_000),
            before: z.string().max(200_000).nullable().default(null),
        })
        .nullable()
        .default(null),
    graph: z
        .object({
            graph: PipelineGraph,
            marks: z.object({
                nodes: z.record(z.string(), z.enum(['new', 'changed'])),
                edges: z.record(z.string(), z.enum(['new', 'changed'])),
            }),
        })
        .nullable()
        .default(null),
    /** Plain lines: what it will do ("Starts WEB-12: it costs money"). */
    notes: z.array(z.string().max(500)).max(20).default([]),
});
export type ProposalPreview = z.infer<typeof ProposalPreview>;
export type ProposalMarks = Readonly<Record<string, ChangeMark>>;

/**
 * What the API worked out about a proposal for its person: why they may not apply it
 * (`blocked`), the warning a second confirm shows (`confirm`), whether it is small and safe
 * (auto-apply may apply it), whether Undo can put it back (and when not, why).
 */
export const ProposalMeta = z.object({
    blocked: z.string().max(300).nullable().default(null),
    confirm: z.string().max(500).nullable().default(null),
    safe: z.boolean().default(false),
    undoable: z.boolean().default(true),
    undoNote: z.string().max(300).nullable().default(null),
    preview: ProposalPreview.nullable().default(null),
});
export type ProposalMeta = z.infer<typeof ProposalMeta>;

/** What a check answers for a proposal that fits. */
export const ProposalCheckOk = z.object({
    ok: z.literal(true),
    title: z.string(),
    projectId: ProjectId.nullable().default(null),
    number: z.number().int().positive().nullable().default(null),
    pipelineId: PipelineId.nullable().default(null),
    pipelineName: z.string().nullable().default(null),
    baseVersion: z.number().int().min(0).nullable().default(null),
    warnings: z.array(z.string()).default([]),
    meta: ProposalMeta,
});
export type ProposalCheckOk = z.infer<typeof ProposalCheckOk>;

/** `POST /api/worker-api/jobs/:jobId/chat/proposals/check`'s answer. */
export const ProposalCheck = z.union([
    z.object({ ok: z.literal(false), error: z.string() }),
    ProposalCheckOk,
]);
export type ProposalCheck = z.infer<typeof ProposalCheck>;

/**
 * `POST …/chat/conversations/:id/messages/:messageId/apply`: the proposals to apply, in order.
 * `confirmed`: the person confirmed the warning of those that need it (else `409`
 * `ProposalNeedsConfirmation`). `auto`: auto-apply asks (only small, safe proposals, only when
 * the person turned it on).
 */
export const ApplyProposalsInput = z.object({
    suggestionIds: z.array(z.uuid()).min(1).max(20),
    confirmed: z.boolean().default(false),
    auto: z.boolean().default(false),
});
export type ApplyProposalsInput = z.input<typeof ApplyProposalsInput>;

/** `POST …/messages/:messageId/undo`: the applied proposals to put back (last first). */
export const UndoProposalsInput = z.object({
    suggestionIds: z.array(z.uuid()).min(1).max(20),
});
export type UndoProposalsInput = z.infer<typeof UndoProposalsInput>;

/** `GET|PUT …/chat/my-settings`: the person's own Ask AI settings. */
export const ChatPersonalSettings = z.object({
    /** "Apply small safe changes without asking": off by default. */
    autoApplySafe: z.boolean(),
});
export type ChatPersonalSettings = z.infer<typeof ChatPersonalSettings>;

/** The codes apply and undo answer with besides the shared ones. */
export const ProposalErrorCode = z.enum([
    'ProposalNeedsConfirmation',
    'ProposalNotFound',
    'ProposalNotUndoable',
]);
export type ProposalErrorCode = z.infer<typeof ProposalErrorCode>;

/**
 * The legacy suggestion kinds the API also applies itself (Apply all, Undo); a skill or agent
 * for a repository or a machine is still made from its card.
 */
export const SERVER_APPLIED_LEGACY = [
    'agentInstructions',
    'skillBody',
    'addSkillToAgent',
    'ticketDescription',
    'pipelineNote',
    'pipelineChange',
    'createSkill',
    'createAgent',
] as const;

/** Whether "Apply all" can apply a suggestion (the API applies it, as the person). */
export function isServerApplied(suggestion: {
    readonly kind: string;
    readonly place?: string;
}): boolean {
    if (ProposalKind.safeParse(suggestion.kind).success) return true;
    if (suggestion.kind === 'createSkill' || suggestion.kind === 'createAgent') {
        return suggestion.place === 'landed';
    }
    return (SERVER_APPLIED_LEGACY as readonly string[]).includes(suggestion.kind);
}

/** A stand-in id for an item another proposal of the answer makes, by its ref (for checks and previews). */
export function refStandInId(ref: string): string {
    let hash = 0x811c9dc5;
    for (let at = 0; at < ref.length; at += 1) {
        hash ^= ref.charCodeAt(at);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    const hex = hash.toString(16).padStart(8, '0');
    return `00000000-0000-4000-8000-0000${hex}`;
}
