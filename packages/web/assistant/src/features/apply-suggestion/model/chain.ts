import {
    agentRefsOfChange,
    type ChatAppliedResult,
    type ChatItemPlace,
    type ChatSuggestion,
} from '@landed/contracts';

// The suggestions of one answer can depend on each other: a pipeline change adds a block for
// an agent a createAgent step makes (`agentRef: "new-agent-1"`), an agent takes a skill a
// createSkill step makes. Such an answer is a chain: its steps are numbered, a step whose
// dependency is not applied yet waits for it, and once it is applied the step uses what it
// made (the real id) in place of the ref.

/** What another step of the answer makes, under the ref it gave it. */
export interface ChainRef {
    readonly ref: string;
    /** The step that makes it, from 1. */
    readonly step: number;
    readonly kind: 'createSkill' | 'createAgent';
    /** Its name as suggested. */
    readonly name: string;
    /** Where it was suggested to go. */
    readonly place: ChatItemPlace;
    /** What applying it made; null while it is not applied. */
    readonly result: ChatAppliedResult | null;
}

/** One suggestion's place in its answer's chain. */
export interface ChainStep {
    /** Its number, from 1; null when the answer is not a chain. */
    readonly number: number | null;
    readonly total: number;
    /** The refs it uses, applied or not. */
    readonly uses: readonly ChainRef[];
    /** The refs it uses that are not applied yet: it waits for them. */
    readonly needs: readonly ChainRef[];
}

/** An answer's suggestions as a chain: whether it is one, its steps and how many are applied. */
export interface Chain {
    readonly isChain: boolean;
    readonly total: number;
    readonly applied: number;
    readonly steps: ReadonlyMap<string, ChainStep>;
}

const isDone = (suggestion: ChatSuggestion): boolean => suggestion.applied && !suggestion.dismissed;

/** The refs a suggestion uses: a pipeline change's agent refs, an agent's skill refs. */
function refsUsedBy(suggestion: ChatSuggestion, known: ReadonlySet<string>): string[] {
    if (suggestion.kind === 'pipelineChange') return agentRefsOfChange(suggestion.ops);
    if (suggestion.kind === 'createAgent') {
        return suggestion.skills.filter((skill) => known.has(skill));
    }
    return [];
}

/** The chain of one answer's suggestions, in the order Claude made them. */
export function chainOf(suggestions: readonly ChatSuggestion[]): Chain {
    const refs = new Map<string, ChainRef>();
    suggestions.forEach((suggestion, index) => {
        if (
            (suggestion.kind === 'createSkill' || suggestion.kind === 'createAgent') &&
            suggestion.ref !== null
        ) {
            refs.set(suggestion.ref, {
                ref: suggestion.ref,
                step: index + 1,
                kind: suggestion.kind,
                name: suggestion.name,
                place: suggestion.result?.place ?? suggestion.place,
                result: isDone(suggestion) ? suggestion.result : null,
            });
        }
    });
    const known = new Set(refs.keys());
    const uses = new Map(
        suggestions.map((suggestion) => [
            suggestion.id,
            refsUsedBy(suggestion, known).flatMap((ref) => {
                const made = refs.get(ref);
                return made === undefined ? [] : [made];
            }),
        ]),
    );
    const isChain = [...uses.values()].some((used) => used.length > 0);
    const total = suggestions.length;
    const steps = new Map(
        suggestions.map((suggestion, index) => {
            const used = uses.get(suggestion.id) ?? [];
            return [
                suggestion.id,
                {
                    number: isChain ? index + 1 : null,
                    total,
                    uses: used,
                    needs: used.filter((made) => made.result === null),
                },
            ];
        }),
    );
    return {
        isChain,
        total,
        applied: suggestions.filter(isDone).length,
        steps,
    };
}

/** The ids a pipeline change's agent refs now have (agents made in Landed). */
export function agentIdsOf(step: ChainStep | undefined): Map<string, string> {
    const ids = new Map<string, string>();
    for (const made of step?.uses ?? []) {
        if (made.kind === 'createAgent' && made.result?.itemId)
            ids.set(made.ref, made.result.itemId);
    }
    return ids;
}
