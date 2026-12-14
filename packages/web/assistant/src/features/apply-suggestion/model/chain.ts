import {
    agentRefsOfChange,
    type AgentPick,
    type ChatAppliedResult,
    type ChatItemPlace,
    type ChatSuggestion,
    type PipelineChangeOp,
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
    readonly kind: ChatSuggestion['kind'];
    /** Its name as suggested. */
    readonly name: string;
    /** Where it was suggested to go (skills and agents); null for other items. */
    readonly place: ChatItemPlace | null;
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

const isDone = (suggestion: ChatSuggestion): boolean =>
    suggestion.applied && !suggestion.dismissed && !suggestion.undone;

/** The block and flow refs of map operations. */
function blockRefsOf(ops: readonly PipelineChangeOp[]): string[] {
    return ops.flatMap((op) =>
        (op.op === 'addBlock' || op.op === 'changeBlock') && op.blockRef !== undefined
            ? [op.blockRef]
            : [],
    );
}

/** The refs a suggestion uses: a map's agent, block and flow refs, an agent's skill refs. */
function refsUsedBy(suggestion: ChatSuggestion, known: ReadonlySet<string>): string[] {
    if (suggestion.kind === 'pipelineChange') {
        return [...agentRefsOfChange(suggestion.ops), ...blockRefsOf(suggestion.ops)];
    }
    if (suggestion.kind === 'createFlow' || suggestion.kind === 'updateFlow') {
        return [...agentRefsOfChange(suggestion.ops), ...blockRefsOf(suggestion.ops)];
    }
    if (suggestion.kind === 'createAgent') {
        return suggestion.skills.filter((skill) => known.has(skill));
    }
    return [];
}

/** The ref an item-making suggestion gives what it makes, and that item's name. */
function madeBy(suggestion: ChatSuggestion): { ref: string; name: string } | null {
    const ref = 'ref' in suggestion ? suggestion.ref : null;
    if (ref === null || ref === undefined) return null;
    if (suggestion.kind === 'createBlock') return { ref, name: suggestion.settings.name };
    if ('name' in suggestion && typeof suggestion.name === 'string') {
        return { ref, name: suggestion.name };
    }
    return { ref, name: suggestion.title };
}

/** The chain of one answer's suggestions, in the order Claude made them. */
export function chainOf(suggestions: readonly ChatSuggestion[]): Chain {
    const refs = new Map<string, ChainRef>();
    suggestions.forEach((suggestion, index) => {
        const made = madeBy(suggestion);
        if (made === null) return;
        refs.set(made.ref, {
            ref: made.ref,
            step: index + 1,
            kind: suggestion.kind,
            name: made.name,
            place:
                suggestion.result?.place ??
                (suggestion.kind === 'createSkill' || suggestion.kind === 'createAgent'
                    ? suggestion.place
                    : null),
            result: isDone(suggestion) ? suggestion.result : null,
        });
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

/**
 * What a pipeline change's agent refs now run, wherever the agent was made: a Landed agent by
 * id, a repository's agent file (by the repository's key, `keyOf`) or a machine's.
 */
export function agentPicksOf(
    step: ChainStep | undefined,
    keyOf: (repositoryId: string) => string | undefined,
): Map<string, AgentPick> {
    const picks = new Map<string, AgentPick>();
    for (const made of step?.uses ?? []) {
        const result = made.result;
        if (made.kind !== 'createAgent' || result === null) continue;
        if (result.itemId !== null) picks.set(made.ref, { landedId: result.itemId });
        else if (result.place === 'machine' && result.name !== null) {
            picks.set(made.ref, { machine: { name: result.name } });
        } else if (result.place === 'repository' && result.name !== null) {
            const repoKey = result.repositoryId === null ? undefined : keyOf(result.repositoryId);
            if (repoKey !== undefined)
                picks.set(made.ref, { repo: { repoKey, name: result.name } });
        }
    }
    return picks;
}
