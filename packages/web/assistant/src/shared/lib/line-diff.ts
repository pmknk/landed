/** One line of a diff: kept, removed from the old text, or added in the new one. */
export interface DiffLine {
    readonly kind: 'same' | 'removed' | 'added';
    readonly text: string;
}

/** The most lines the diff compares exactly; past it, old then new are listed whole. */
const MAX_LINES = 2_000;

/** A line diff of two texts (longest common subsequence), oldest line first. */
export function lineDiff(before: string, after: string): DiffLine[] {
    const a = before === '' ? [] : before.split('\n');
    const b = after === '' ? [] : after.split('\n');
    if (a.length > MAX_LINES || b.length > MAX_LINES) {
        return [
            ...a.map((text): DiffLine => ({ kind: 'removed', text })),
            ...b.map((text): DiffLine => ({ kind: 'added', text })),
        ];
    }
    // lengths[i][j]: the longest common subsequence of a[i…] and b[j…].
    const lengths: number[][] = Array.from({ length: a.length + 1 }, () =>
        new Array<number>(b.length + 1).fill(0),
    );
    for (let i = a.length - 1; i >= 0; i -= 1) {
        const row = lengths[i] ?? [];
        const next = lengths[i + 1] ?? [];
        for (let j = b.length - 1; j >= 0; j -= 1) {
            row[j] =
                a[i] === b[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
        }
    }
    const lines: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            lines.push({ kind: 'same', text: a[i] ?? '' });
            i += 1;
            j += 1;
        } else if ((lengths[i + 1]?.[j] ?? 0) >= (lengths[i]?.[j + 1] ?? 0)) {
            lines.push({ kind: 'removed', text: a[i] ?? '' });
            i += 1;
        } else {
            lines.push({ kind: 'added', text: b[j] ?? '' });
            j += 1;
        }
    }
    for (; i < a.length; i += 1) lines.push({ kind: 'removed', text: a[i] ?? '' });
    for (; j < b.length; j += 1) lines.push({ kind: 'added', text: b[j] ?? '' });
    return lines;
}

/** A diff with long runs of kept lines folded to `context` lines around each change. */
export type FoldedLine = DiffLine | { readonly kind: 'folded'; readonly count: number };

export function foldDiff(lines: readonly DiffLine[], context = 2): FoldedLine[] {
    const near = lines.map((_, index) =>
        lines
            .slice(Math.max(0, index - context), index + context + 1)
            .some(({ kind }) => kind !== 'same'),
    );
    const folded: FoldedLine[] = [];
    let hidden = 0;
    lines.forEach((line, index) => {
        if (line.kind === 'same' && !near[index]) {
            hidden += 1;
            return;
        }
        if (hidden > 0) folded.push({ kind: 'folded', count: hidden });
        hidden = 0;
        folded.push(line);
    });
    if (hidden > 0) folded.push({ kind: 'folded', count: hidden });
    return folded;
}
