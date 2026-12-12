/** One line of a diff: kept, removed or added. */
export interface DiffLine {
    readonly kind: 'same' | 'removed' | 'added';
    readonly text: string;
}

/** A line diff of two short texts by their longest common subsequence. */
export function lineDiff(before: string, after: string): DiffLine[] {
    const a = before === '' ? [] : before.replace(/\n$/, '').split('\n');
    const b = after === '' ? [] : after.replace(/\n$/, '').split('\n');
    const width = b.length + 1;
    // table[i * width + j]: the longest common subsequence of a[i..] and b[j..].
    const table = new Uint32Array((a.length + 1) * width);
    const at = (i: number, j: number) => table[i * width + j] ?? 0;
    for (let i = a.length - 1; i >= 0; i -= 1) {
        for (let j = b.length - 1; j >= 0; j -= 1) {
            table[i * width + j] =
                a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
        }
    }
    const lines: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        const left = a[i];
        const right = b[j];
        if (left !== undefined && right !== undefined && left === right) {
            lines.push({ kind: 'same', text: left });
            i += 1;
            j += 1;
        } else if (left !== undefined && (right === undefined || at(i + 1, j) >= at(i, j + 1))) {
            lines.push({ kind: 'removed', text: left });
            i += 1;
        } else if (right !== undefined) {
            lines.push({ kind: 'added', text: right });
            j += 1;
        }
    }
    return lines;
}
