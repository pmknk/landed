import { z } from 'zod';
import {
    MAX_AGENT_DESCRIPTION_LENGTH,
    MAX_AGENT_INSTRUCTIONS_LENGTH,
} from '../library/agent.schema';
import { MAX_BLOCK_DESCRIPTION_LENGTH } from '../library/block.schema';
import { MAX_INSTRUCTION_BODY_LENGTH } from '../library/instruction.schema';
import { MAX_SKILL_DESCRIPTION_LENGTH, MAX_SKILL_TEXT_LENGTH } from '../library/skill.schema';
import { MAX_PIPELINE_TEXT_LENGTH } from '../pipeline/pipeline.schema';
import { ProjectId } from '../project/project.schema';
import { WorkerId } from '../worker/worker.schema';
import {
    MAX_TASK_LENGTH,
    MAX_TICKET_DESCRIPTION_LENGTH,
    MAX_TICKET_TITLE_LENGTH,
} from './ticket.schema';

// "Help me write": Claude writes or rewrites one text field (a ticket's "What should change",
// an agent's instructions, a skill's SKILL.md…) on a worker the person picks. It is a test-run
// style job (`write`): the worker runs `claude -p` with no tools (or, with "Let Claude look at
// the code", read-only Read, Grep and Glob in the project's primary repository folder), a small
// budget and a JSON schema, and finishes with the suggested text and a short note. Nothing is
// saved: the person replaces the field's text, inserts it below, or drops it. The Anthropic
// API key stays on the worker; the payload carries only the field's text and its context.
//
//   POST /api/workspaces/:workspaceId/write-help              WriteHelpInput → 201 WriteHelp
//   GET  /api/workspaces/:workspaceId/write-help/:id          → 200 WriteHelp
//   POST /api/workspaces/:workspaceId/write-help/:id/cancel   → 200 WriteHelp (stops its job)
//
// Any member of the workspace may ask, for a field they can edit; a worker that is not online
// is refused with `WorkerOffline` (422).

/** The fields Claude helps write. */
export const WriteFieldKind = z.enum([
    'ticketTitle',
    'ticketDescription',
    'agentDescription',
    'agentInstructions',
    'nodeInstructions',
    'skillWhen',
    'skillBody',
    'blockWhen',
    'flowDescription',
    'taskText',
    'personQuestion',
    'instructionBody',
]);
export type WriteFieldKind = z.infer<typeof WriteFieldKind>;

/** The quick asks ("chips") a field offers. */
export const WriteIntent = z.enum(['fromNotes', 'clearer', 'shorter', 'criteria']);
export type WriteIntent = z.infer<typeof WriteIntent>;

/** The longest text a field holds, by kind: Claude's text is kept under it. */
export const WRITE_FIELD_MAX_LENGTH: Readonly<Record<WriteFieldKind, number>> = {
    ticketTitle: MAX_TICKET_TITLE_LENGTH,
    ticketDescription: MAX_TICKET_DESCRIPTION_LENGTH,
    agentDescription: MAX_AGENT_DESCRIPTION_LENGTH,
    agentInstructions: MAX_AGENT_INSTRUCTIONS_LENGTH,
    nodeInstructions: MAX_PIPELINE_TEXT_LENGTH,
    skillWhen: MAX_SKILL_DESCRIPTION_LENGTH,
    skillBody: MAX_SKILL_TEXT_LENGTH,
    blockWhen: MAX_BLOCK_DESCRIPTION_LENGTH,
    flowDescription: MAX_BLOCK_DESCRIPTION_LENGTH,
    taskText: MAX_TASK_LENGTH,
    personQuestion: MAX_PIPELINE_TEXT_LENGTH,
    instructionBody: MAX_INSTRUCTION_BODY_LENGTH,
};

/** The quick asks each field offers, in order. */
export const WRITE_INTENTS: Readonly<Record<WriteFieldKind, readonly WriteIntent[]>> = {
    ticketTitle: ['fromNotes', 'clearer', 'shorter'],
    ticketDescription: ['fromNotes', 'clearer', 'shorter', 'criteria'],
    agentDescription: ['fromNotes', 'clearer', 'shorter'],
    agentInstructions: ['fromNotes', 'clearer', 'shorter', 'criteria'],
    nodeInstructions: ['fromNotes', 'clearer', 'shorter', 'criteria'],
    skillWhen: ['fromNotes', 'clearer', 'shorter'],
    skillBody: ['fromNotes', 'clearer', 'shorter', 'criteria'],
    blockWhen: ['fromNotes', 'clearer', 'shorter'],
    flowDescription: ['fromNotes', 'clearer', 'shorter'],
    taskText: ['fromNotes', 'clearer', 'shorter', 'criteria'],
    personQuestion: ['fromNotes', 'clearer', 'shorter'],
    instructionBody: ['fromNotes', 'clearer', 'shorter'],
};

/** Short fields run on the small model; the rest on the middle one. */
export const writeModelOf = (field: WriteFieldKind): 'sonnet' | 'haiku' =>
    field === 'ticketTitle' ? 'haiku' : 'sonnet';

/** What one help may spend, in US dollars. */
export const WRITE_BUDGET_USD = 0.2;
/** The turns a help takes without tools: one answer (and the structured output it gives). */
export const WRITE_MAX_TURNS = 2;
/** The turns a help may take while it reads the code. */
export const WRITE_MAX_TURNS_WITH_CODE = 8;
/** The tools a help may use while it reads the code: reading only. */
export const WRITE_CODE_TOOLS = ['Read', 'Grep', 'Glob'] as const;

/** The longest free ask ("What do you want?"), in characters. */
export const MAX_WRITE_REQUEST_LENGTH = 2_000;
/** How many other fields of the form a help may carry as context. */
export const MAX_WRITE_CONTEXT_ITEMS = 12;
/** The longest value of one context item, in characters. */
export const MAX_WRITE_CONTEXT_VALUE_LENGTH = 4_000;
/** The longest text a help starts from, in characters. */
export const MAX_WRITE_TEXT_LENGTH = MAX_SKILL_TEXT_LENGTH;

/** One other field of the form that helps Claude: "Project", "Agent name", "Repositories"… */
export const WriteContextItem = z.object({
    label: z.string().trim().min(1).max(60),
    value: z.string().max(MAX_WRITE_CONTEXT_VALUE_LENGTH),
});
export type WriteContextItem = z.infer<typeof WriteContextItem>;

/** What Claude is asked to write, as the job carries it to the worker. */
export const WriteSpec = z.object({
    field: WriteFieldKind,
    /** The field's text as it is now (may be empty). */
    text: z.string().max(MAX_WRITE_TEXT_LENGTH),
    /** The quick asks picked, each at most once; may be empty when the person said it. */
    intents: z
        .array(WriteIntent)
        .max(WriteIntent.options.length)
        .refine((intents) => new Set(intents).size === intents.length),
    /** The person's own words; may be empty when a quick ask was picked. */
    request: z.string().trim().max(MAX_WRITE_REQUEST_LENGTH),
    context: z.array(WriteContextItem).max(MAX_WRITE_CONTEXT_ITEMS),
    /** Whether Claude may read the project's primary repository (read-only tools). */
    readCode: z.boolean(),
});
export type WriteSpec = z.infer<typeof WriteSpec>;

/** What a `write` job carries: the spec, and the model it runs on (`writeModelOf`). */
export const JobWrite = WriteSpec.extend({ model: z.enum(['sonnet', 'haiku']) });
export type JobWrite = z.infer<typeof JobWrite>;

/** `POST …/write-help`: the field, the ask, the worker, and the project it belongs to. */
export const WriteHelpInput = WriteSpec.extend({
    workerId: WorkerId,
    /** The project the field belongs to (a ticket's, a task's); null for a library item. */
    projectId: ProjectId.nullable().default(null),
}).superRefine((input, ctx) => {
    if (input.intents.length === 0 && input.request === '') {
        ctx.addIssue({ code: 'custom', path: ['request'], params: { reason: 'askNeeded' } });
    }
    if (input.readCode && input.projectId === null) {
        ctx.addIssue({ code: 'custom', path: ['readCode'], params: { reason: 'noProject' } });
    }
});
export type WriteHelpInput = z.input<typeof WriteHelpInput>;

/** The JSON Schema of Claude's answer (`claude --json-schema`): the text and a short note. */
export const WRITE_ANSWER_JSON_SCHEMA = {
    type: 'object',
    properties: {
        text: {
            type: 'string',
            description: 'The full new text of the field, ready to use as it is.',
        },
        note: {
            type: 'string',
            description: 'One or two sentences for the person: what you changed and why.',
        },
    },
    required: ['text', 'note'],
    additionalProperties: false,
} as const;
