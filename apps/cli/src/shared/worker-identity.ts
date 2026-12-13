// The worker's name in its workspace, as the last hello told it: messages that name this
// machine ("playwright is not configured in Claude Code on build-box") use it.

let workerName: string | null = null;

export function setWorkerName(name: string): void {
    workerName = name;
}

/** The worker's name, or the host's name before the first hello. */
export function workerNameOr(fallback: string): string {
    return workerName ?? fallback;
}
