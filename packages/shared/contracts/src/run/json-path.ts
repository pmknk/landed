// A small, safe JSONPath subset shared by the worker (HTTP block fields) and the API (the
// Wait block's webhook): `$`, `.name`, `['name']`, `[0]`, `[*]` and `.*`. No filters or scripts.
// A path with a wildcard gives an array of what it found.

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

/**
 * A webhook condition (`$.conclusion == "success"`, `$.status != "failed"`, or a path alone,
 * true when what it finds is truthy): one JSONPath, then optionally `==` or `!=` and a JSON
 * literal (a string in double quotes, a number, `true`, `false` or `null`). Throws on a
 * condition outside this form.
 */
export function evaluateJsonCondition(root: unknown, condition: string): boolean {
    const text = condition.trim();
    const match = /^(\$\S*)\s*(?:(==|!=)\s*(.+))?$/.exec(text);
    if (match === null) throw new Error(`${condition} is not a condition ($.path == "value")`);
    const found = evaluateJsonPath(root, match[1] ?? '$');
    if (match[2] === undefined) {
        return !(
            found === undefined ||
            found === null ||
            found === false ||
            found === '' ||
            found === 0
        );
    }
    let literal: unknown;
    try {
        literal = JSON.parse(match[3] ?? '');
    } catch {
        throw new Error(`${match[3] ?? ''} is not a JSON value ("text", 1, true, null)`);
    }
    const same = JSON.stringify(found ?? null) === JSON.stringify(literal);
    return match[2] === '==' ? same : !same;
}

/** Whether a webhook condition has the form `evaluateJsonCondition` reads. */
export function isJsonCondition(condition: string): boolean {
    try {
        evaluateJsonCondition({}, condition);
        return true;
    } catch {
        return false;
    }
}
