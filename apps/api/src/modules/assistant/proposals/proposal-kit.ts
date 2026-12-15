import type {
    ChatAppliedResult,
    ChatSuggestion,
    ProposalField,
    ProposalMeta,
    ProposalPreview,
} from '@landed/contracts';
import { ZodError } from 'zod';

// What every proposal handler shares: who applies, what earlier proposals of the same answer
// made, what a check answers, what applying keeps for Undo, and plain-words errors.

/** The person a proposal is checked or applied for, with their role. */
export interface Person {
    readonly userId: string;
    readonly workspaceId: string;
    /** Owner or Admin. */
    readonly admin: boolean;
    readonly name: string;
}

/** An item an earlier proposal of the answer makes, by its ref (id null until it is made). */
export interface MadeRef {
    readonly ref: string;
    readonly kind: string;
    readonly name: string;
    readonly id: string | null;
    readonly outputs: readonly { key: string; label: string; fields: readonly string[] }[];
    /** Its step in the change set, from 1. */
    readonly step?: number;
    /** What applying it made (a Landed item, or a repository's or a machine's file). */
    readonly result?: ChatAppliedResult | null;
}

export interface ProposalContext extends Person {
    readonly refs: ReadonlyMap<string, MadeRef>;
    /** `updateMachineItem` checked on the worker that has the file: its text there now. */
    readonly liveText?: string | null;
}

export type ProposalOf<K extends ChatSuggestion['kind']> = Extract<ChatSuggestion, { kind: K }>;

/** A proposal that does not fit, with why in plain words (Claude retries on it; a card shows it). */
export class ProposalRefused extends Error {}

/** What a check works out for a proposal's card. */
export interface Inspection {
    readonly title: string;
    readonly projectId?: string | null;
    readonly number?: number | null;
    readonly pipelineId?: string | null;
    readonly pipelineName?: string | null;
    readonly baseVersion?: number | null;
    readonly warnings?: readonly string[];
    readonly meta: ProposalMeta;
}

/** What applying made, and what Undo needs (null: it cannot be undone). */
export interface Applied {
    readonly result: ChatAppliedResult | null;
    readonly undo: UndoRecord | null;
}

/** What Undo needs, as JSON: its kind and the state to put back. */
export interface UndoRecord {
    readonly type: string;
    readonly [key: string]: unknown;
}

/** One handler of proposal kinds. */
export interface ProposalHandler {
    inspect(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Inspection>;
    apply(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Applied>;
    undo(ctx: Person, proposal: ChatSuggestion, record: UndoRecord): Promise<void>;
}

const LIMIT = 4_000;

/** A value as a person reads it in a before/after table. */
export function shown(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    const text =
        typeof value === 'string'
            ? value
            : typeof value === 'number' || typeof value === 'boolean'
              ? String(value)
              : Array.isArray(value) && value.every((one) => typeof one === 'string')
                ? value.join(', ')
                : JSON.stringify(value);
    return text.length > LIMIT ? `${text.slice(0, LIMIT - 1)}…` : text;
}

/** A before/after row; null when nothing changes. */
export function row(label: string, before: unknown, after: unknown): ProposalField | null {
    const was = shown(before);
    const will = shown(after);
    return was === will ? null : { label, before: was, after: will };
}

export const rows = (...all: (ProposalField | null)[]): ProposalField[] =>
    all.filter((one): one is ProposalField => one !== null);

export function preview(parts: Partial<ProposalPreview>): ProposalPreview {
    return {
        fields: parts.fields ?? [],
        code: parts.code ?? null,
        graph: parts.graph ?? null,
        notes: parts.notes ?? [],
    };
}

export function meta(parts: Partial<ProposalMeta>): ProposalMeta {
    return {
        blocked: parts.blocked ?? null,
        confirm: parts.confirm ?? null,
        safe: parts.safe ?? false,
        undoable: parts.undoable ?? true,
        undoNote: parts.undoNote ?? null,
        preview: parts.preview ?? null,
    };
}

export const ADMIN_ONLY = 'Only an Owner or an Admin may apply this.';
export const COSTS_MONEY = 'Starting or re-running work runs agents on a worker: it costs money.';

/** Why a person may not apply a change only Owners and Admins make. */
export const adminOnly = (person: Person): string | null => (person.admin ? null : ADMIN_ONLY);

/** Thrown error → plain words for a card (never a stack, never a secret). */
export function errorText(error: unknown): string {
    if (error instanceof ProposalRefused) return error.message;
    if (error instanceof ZodError) {
        return `It does not fit: ${error.issues
            .slice(0, 5)
            .map((issue) => `${issue.path.join('.') || 'value'} ${issue.message}`)
            .join('; ')}`;
    }
    if (!(error instanceof Error)) return 'It could not be applied.';
    const known: Record<string, string> = {
        NotAllowedToEditLibrary: 'Only an Owner or an Admin may change the library.',
        NotAllowedToEditPipeline: 'Only an Owner or an Admin may change pipelines.',
        NotAllowedToEditProjects: "Only an Owner or an Admin may change a project's settings.",
        NotAllowedToAllowAllCommands: 'Only an Owner may turn on "All commands".',
        ConcurrencyError: 'It changed meanwhile: ask again so the proposal starts from now.',
        TicketNotDraft: 'Only a draft can be changed or started this way.',
        TicketFinished: 'The ticket is done or stopped.',
        TicketNotFinished: 'The ticket is still running.',
        TicketNotStuck: 'The ticket is not stuck.',
        StepCannotRun: 'That step cannot run again now.',
        InboxItemClosed: 'Someone already answered it, or the ticket moved on.',
        InvalidAnswer: 'The answer does not fit the question.',
        PipelineIsDefault: "The project's default pipeline cannot be deleted.",
        PipelineInUse: 'A ticket runs on that pipeline.',
        TooManyPipelines: 'The project has as many pipelines as it may.',
        BlockKindChanged: "A block's kind cannot change.",
        UnknownTicketType: 'The project has no such ticket type.',
        MemoryNameTaken: 'A memory with that name is already in that scope.',
        InstructionNameTaken: 'An instruction with that name already exists.',
        SkillFolderTaken: 'A skill with that folder name already exists.',
        ProjectKeyTaken: 'Another project has that key.',
    };
    const problems = (error as { problems?: readonly { code?: string }[] }).problems;
    if (Array.isArray(problems) && problems.length > 0) {
        return `${error.name}: ${problems
            .slice(0, 6)
            .map((one) => one.code ?? '?')
            .join(', ')}`;
    }
    return known[error.name] ?? (error.message.trim() === '' ? error.name : error.message);
}
