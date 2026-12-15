import {
    ApplyProposalsInput,
    ChatSuggestionCheckInput,
    ChatSuggestionInput,
    isServerApplied,
    type ChatConversation,
    type ChatSuggestion,
    type ProposalCheck,
} from '@landed/contracts';
import { DomainError } from '@landed/kernel';
import type { ChatUseCases, ProposalOutcome } from '@landed/run';
import { LEGACY_KINDS, LegacyProposals } from './legacy-proposals';
import { LIBRARY_KINDS, LibraryProposals } from './library-proposals';
import { MACHINE_KINDS, MachineProposals } from './machine-proposals';
import type { ProposalDeps } from './proposal-deps';
import {
    errorText,
    ProposalRefused,
    type MadeRef,
    type Person,
    type ProposalContext,
    type ProposalHandler,
    type UndoRecord,
} from './proposal-kit';
import { PROJECT_KINDS, ProjectProposals } from './project-proposals';
import { TICKET_KINDS, TicketProposals } from './ticket-proposals';

/** Apply was asked without confirming proposals whose card warns (409). */
export class ProposalNeedsConfirmation extends DomainError {
    override readonly name = 'ProposalNeedsConfirmation';
}

/** A suggestion the answer does not hold, or one the API does not apply (404). */
export class ProposalNotFound extends DomainError {
    override readonly name = 'ProposalNotFound';
}

/** The kind of item an earlier proposal makes, as a later one names it by ref. */
const REF_KINDS: Readonly<Record<string, string>> = {
    createBlock: 'block',
    createFlow: 'flow',
    createSkill: 'skill',
    createAgent: 'agent',
    createInstruction: 'instruction',
    createMcpServer: 'mcpServer',
    createTicket: 'ticket',
    createPipeline: 'pipeline',
};

type Member = { userId: string; workspaceId: string };

/**
 * Ask AI's proposals, checked and applied as the person: a check works out a proposal's card
 * (preview, who may apply it, a second confirm, safe for auto-apply, Undo) when Claude makes
 * it; Apply runs the proposals of one answer in order with the use cases the UI uses, and when
 * one fails puts back the ones it applied before (their Undo) and applies none after it; Undo
 * puts applied ones back, last first.
 */
export class ProposalsService {
    private readonly handlers: ReadonlyMap<string, ProposalHandler>;

    constructor(
        private readonly deps: ProposalDeps,
        private readonly chat: ChatUseCases,
    ) {
        const map = new Map<string, ProposalHandler>();
        const library = new LibraryProposals(deps);
        const tickets = new TicketProposals(deps);
        const project = new ProjectProposals(deps);
        const legacy = new LegacyProposals(deps);
        for (const kind of LIBRARY_KINDS) map.set(kind, library);
        for (const kind of TICKET_KINDS) map.set(kind, tickets);
        for (const kind of PROJECT_KINDS) map.set(kind, project);
        for (const kind of LEGACY_KINDS) map.set(kind, legacy);
        const machine = new MachineProposals(deps);
        for (const kind of MACHINE_KINDS) map.set(kind, machine);
        this.handlers = map;
    }

    private handler(kind: string): ProposalHandler {
        const handler = this.handlers.get(kind);
        if (handler === undefined) throw new ProposalRefused(`${kind} cannot be applied here.`);
        return handler;
    }

    async person(member: Member): Promise<Person> {
        const [name, admin] = await Promise.all([
            this.deps.people.memberName(member.userId, member.workspaceId),
            this.deps.people.isOwnerOrAdmin(member.userId, member.workspaceId),
        ]);
        if (name === null) throw new ProposalNotFound();
        return { ...member, name, admin };
    }

    /** The check the worker asks for when Claude makes a proposal (as the conversation's person). */
    async check(member: Member, body: unknown): Promise<ProposalCheck> {
        const parsed = ChatSuggestionCheckInput.safeParse(body);
        if (!parsed.success) {
            return {
                ok: false,
                error: `The proposal does not fit its kind: ${parsed.error.issues
                    .slice(0, 8)
                    .map((issue) => `${issue.path.join('.') || 'kind'}: ${issue.message}`)
                    .join('; ')}`,
            };
        }
        const person = await this.person(member);
        const refs = new Map<string, MadeRef>(
            parsed.data.refs.map((one) => [
                one.ref,
                { ...one, id: null, outputs: one.outputs.map((o) => ({ ...o })) },
            ]),
        );
        const input = parsed.data.suggestion;
        const suggestion = { ...stub(input), ...input } as ChatSuggestion;
        try {
            const inspected = await this.handler(input.kind).inspect(
                { ...person, refs, liveText: parsed.data.liveText ?? null },
                suggestion,
            );
            return {
                ok: true,
                title: inspected.title,
                projectId: inspected.projectId ?? null,
                number: inspected.number ?? null,
                pipelineId: inspected.pipelineId ?? null,
                pipelineName: inspected.pipelineName ?? null,
                baseVersion: inspected.baseVersion ?? null,
                warnings: [...(inspected.warnings ?? [])],
                meta: inspected.meta,
            };
        } catch (error) {
            return { ok: false, error: errorText(error) };
        }
    }

    /** What earlier proposals of the answer made (or will make), by ref. */
    private refsOf(suggestions: readonly ChatSuggestion[]): Map<string, MadeRef> {
        const refs = new Map<string, MadeRef>();
        for (const [index, one] of suggestions.entries()) {
            const ref = 'ref' in one ? one.ref : null;
            const kind = REF_KINDS[one.kind];
            if (ref === null || ref === undefined || kind === undefined) continue;
            const name =
                one.kind === 'createBlock'
                    ? one.settings.name
                    : 'name' in one && typeof one.name === 'string'
                      ? one.name
                      : 'title' in one
                        ? one.title
                        : ref;
            const outputs =
                one.kind === 'createBlock'
                    ? one.settings.outputs
                    : one.kind === 'createFlow'
                      ? one.outputs
                      : [];
            const made = one.applied && !one.undone && !one.dismissed ? one.result : null;
            refs.set(ref, {
                ref,
                kind,
                name,
                step: index + 1,
                result: made,
                id: made?.itemId ?? null,
                outputs: outputs.map(({ key, label, fields }) => ({
                    key,
                    label,
                    fields: fields.map((field) => field.name),
                })),
            });
        }
        return refs;
    }

    /**
     * Applies proposals of one answer, in the order asked. Already applied ones are skipped.
     * Nothing is applied when one needs a confirm the person did not give, or (auto-apply)
     * when the person did not turn it on; then each is inspected again and applied; at the
     * first failure the ones applied before in this call are put back.
     */
    async apply(
        member: Member & { conversationId: string; messageId: string },
        body: ApplyProposalsInput,
    ): Promise<ChatConversation> {
        const input = ApplyProposalsInput.parse(body);
        const person = await this.person(member);
        const answer = await this.chat.answer(member);
        const byId = new Map(answer.suggestions.map((one) => [one.id, one]));
        let wanted = input.suggestionIds.map((id) => {
            const found = byId.get(id);
            if (found === undefined || !isServerApplied(found)) throw new ProposalNotFound();
            return found;
        });
        wanted = wanted.filter((one) => !one.applied && !one.dismissed);
        // In the answer's order, which is the order its steps depend on each other: a step
        // names only refs of steps before it.
        const position = new Map(answer.suggestions.map((one, index) => [one.id, index]));
        wanted.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
        if (input.auto) {
            const settings = await this.chat.personalSettings(member);
            if (!settings.autoApplySafe) return this.chat.get(member);
            wanted = wanted.filter((one) => one.meta?.safe === true);
        }
        if (wanted.length === 0) return this.chat.get(member);

        // First pass: nothing is applied when a warning is not confirmed.
        const refs = this.refsOf(answer.suggestions);
        if (!input.confirmed) {
            for (const one of wanted) {
                const inspected = await this.handler(one.kind)
                    .inspect({ ...person, refs }, one)
                    .catch(() => null);
                if (inspected?.meta.confirm != null || (one.meta?.confirm ?? null) !== null) {
                    throw new ProposalNeedsConfirmation(
                        inspected?.meta.confirm ?? one.meta?.confirm ?? 'Confirm first.',
                    );
                }
                if (input.auto && inspected !== null && !inspected.meta.safe) {
                    throw new ProposalNeedsConfirmation(
                        'Only small, safe changes apply by themselves.',
                    );
                }
            }
        }

        const outcomes: ProposalOutcome[] = [];
        const done: { suggestion: ChatSuggestion; undo: UndoRecord | null }[] = [];
        for (const one of wanted) {
            const ctx: ProposalContext = { ...person, refs };
            try {
                const inspected = await this.handler(one.kind).inspect(ctx, one);
                if (inspected.meta.blocked !== null)
                    throw new ProposalRefused(inspected.meta.blocked);
                if (input.auto && !inspected.meta.safe) {
                    throw new ProposalRefused('Only small, safe changes apply by themselves.');
                }
                const applied = await this.handler(one.kind).apply(ctx, one);
                done.push({ suggestion: one, undo: applied.undo });
                outcomes.push({
                    type: 'applied',
                    suggestionId: one.id,
                    result: applied.result,
                    undo: applied.undo,
                    autoApplied: input.auto,
                });
                const ref = 'ref' in one ? one.ref : null;
                const made = ref === null || ref === undefined ? undefined : refs.get(ref);
                if (made !== undefined && applied.result !== null) {
                    refs.set(made.ref, {
                        ...made,
                        id: applied.result.itemId ?? null,
                        result: applied.result,
                    });
                }
            } catch (error) {
                const reason = errorText(error);
                // Put back what this call applied, last first; what cannot be undone stays.
                let putBack = 0;
                const kept: string[] = [];
                for (const earlier of [...done].reverse()) {
                    if (earlier.undo === null) {
                        kept.push(earlier.suggestion.title);
                        continue;
                    }
                    try {
                        await this.handler(earlier.suggestion.kind).undo(
                            person,
                            earlier.suggestion,
                            earlier.undo,
                        );
                        putBack += 1;
                        const at = outcomes.findIndex(
                            (outcome) => outcome.suggestionId === earlier.suggestion.id,
                        );
                        if (at !== -1) outcomes.splice(at, 1);
                    } catch {
                        kept.push(earlier.suggestion.title);
                    }
                }
                const note = [
                    putBack > 0
                        ? `${putBack} change${putBack === 1 ? '' : 's'} applied before it put back.`
                        : '',
                    kept.length > 0 ? `Still applied: ${kept.join(', ')}.` : '',
                    wanted.length > done.length + 1 ? 'The ones after it were not applied.' : '',
                ]
                    .filter((line) => line !== '')
                    .join(' ');
                outcomes.push({
                    type: 'failed',
                    suggestionId: one.id,
                    error: note === '' ? reason : `${reason} ${note}`,
                });
                break;
            }
        }
        return this.chat.recordProposals(member, outcomes);
    }

    /** Puts applied proposals back, in the order asked (the panel asks last first). */
    async undo(
        member: Member & { conversationId: string; messageId: string },
        suggestionIds: readonly string[],
    ): Promise<ChatConversation> {
        const person = await this.person(member);
        const answer = await this.chat.answer(member);
        const outcomes: ProposalOutcome[] = [];
        for (const id of suggestionIds) {
            const one = answer.suggestions.find((suggestion) => suggestion.id === id);
            if (one === undefined) throw new ProposalNotFound();
            const record = answer.undo[id] as UndoRecord | undefined;
            if (!one.applied || record === undefined) continue;
            try {
                await this.handler(one.kind).undo(person, one, record);
                outcomes.push({ type: 'undone', suggestionId: id });
            } catch (error) {
                outcomes.push({
                    type: 'failed',
                    suggestionId: id,
                    error: `Undo failed: ${errorText(error)}`,
                });
                break;
            }
        }
        return this.chat.recordProposals(member, outcomes);
    }
}

/** The fields a stored suggestion has besides what Claude passed, for checking a new one. */
function stub(input: ChatSuggestionInput) {
    return {
        id: '00000000-0000-4000-8000-000000000000',
        title: '',
        projectId: 'projectId' in input ? input.projectId : null,
        number: null,
        skillName: null,
        pipelineName: null,
        baseVersion: null,
        repositoryId: null,
        applied: false,
        dismissed: false,
        result: null,
        meta: null,
        error: null,
        undone: false,
        autoApplied: false,
        canUndo: false,
    };
}
