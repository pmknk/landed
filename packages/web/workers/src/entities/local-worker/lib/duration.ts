/** A duration as Landed shows uptimes: "12s", "6m 12s", "2h 14m", "3d 4h". */
export function shortDuration(ms: number): string {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3_600);
    const minutes = Math.floor((seconds % 3_600) / 60);
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
}

/** `name` with its trailing number one up (`worker-4` → `worker-5`; `build` → `build-2`). */
export function nextWorkerName(name: string): string {
    const match = /^(.*?)-?(\d+)$/.exec(name);
    if (match && match[2] !== undefined) {
        const base = match[1] ?? '';
        return `${base}${base === '' ? '' : '-'}${Number(match[2]) + 1}`;
    }
    return `${name}-2`;
}

/** `count` names from `first` on, skipping `taken` ones (the main process does the same). */
export function workerNamesFrom(
    first: string,
    count: number,
    taken: ReadonlySet<string>,
): string[] {
    const names = [first];
    let candidate = first;
    while (names.length < count) {
        candidate = nextWorkerName(candidate);
        if (!taken.has(candidate)) names.push(candidate);
    }
    return names;
}
