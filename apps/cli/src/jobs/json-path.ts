// A small, safe JSONPath subset for HTTP block fields: `$`, `.name`, `['name']`, `[0]`, `[*]`
// and `.*`. No filters or scripts. A path with a wildcard gives an array of what it found.

type Step =
    | { readonly kind: 'key'; readonly key: string }
    | { readonly kind: 'index'; readonly index: number }
    | { readonly kind: 'all' };

/** The path's steps, or null when it is not in the subset. */
export function parseJsonPath(path: string): Step[] | null {
    const text = path.trim();
    if (!text.startsWith('$')) return null;
    const steps: Step[] = [];
    let at = 1;
    while (at < text.length) {
        const rest = text.slice(at);
        let match: RegExpMatchArray | null;
        if ((match = rest.match(/^\.([A-Za-z_$][\w$-]*)/))) {
            steps.push({ kind: 'key', key: match[1] ?? '' });
        } else if ((match = rest.match(/^\.\*|^\[\*\]/))) {
            steps.push({ kind: 'all' });
        } else if ((match = rest.match(/^\[(\d+)\]/))) {
            steps.push({ kind: 'index', index: Number(match[1]) });
        } else if ((match = rest.match(/^\['((?:[^'\\]|\\.)*)'\]|^\["((?:[^"\\]|\\.)*)"\]/))) {
            steps.push({ kind: 'key', key: (match[1] ?? match[2] ?? '').replace(/\\(.)/g, '$1') });
        } else {
            return null;
        }
        at += match[0].length;
    }
    return steps;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What the path finds in `root`: the value, an array for a path with a wildcard, or undefined
 * when nothing is there. Throws on a path outside the subset.
 */
export function evaluateJsonPath(root: unknown, path: string): unknown {
    const steps = parseJsonPath(path);
    if (steps === null)
        throw new Error(`${path} is not a supported JSONPath ($.a.b, $.a[0], $.items[*].id)`);
    let values: unknown[] = [root];
    let many = false;
    for (const step of steps) {
        const next: unknown[] = [];
        for (const value of values) {
            if (step.kind === 'key') {
                if (isRecord(value) && Object.hasOwn(value, step.key)) next.push(value[step.key]);
            } else if (step.kind === 'index') {
                if (Array.isArray(value) && step.index < value.length) next.push(value[step.index]);
            } else if (Array.isArray(value)) {
                next.push(...value);
            } else if (isRecord(value)) {
                next.push(...Object.values(value));
            }
        }
        if (step.kind === 'all') many = true;
        values = next;
    }
    return many ? values : values[0];
}
