import { FAILED_OUTPUT_KEY, type OutputData } from '@landed/contracts';

/** The output a library block finished with, and that output's fields. */
export interface BlockResult {
    readonly output: string;
    readonly data: OutputData;
}

/** The built-in Failed output, with what went wrong (and the HTTP status, for HTTP blocks). */
export function failedResult(
    error: string,
    extra: Readonly<Record<string, string>> = {},
): BlockResult {
    return { output: FAILED_OUTPUT_KEY, data: { ...extra, error } };
}

/** What a block runs with: where, until when, how it logs, and the worker's secrets. */
export interface BlockRunContext {
    /** The folder it runs in: a repository's worktree, or the ticket's folder. */
    readonly cwd: string;
    /**
     * Scripts: variables on top of its own, `LANDED_TICKET_DIR` and `LANDED_REPO_<KEY>` (where
     * the ticket's folder and each repository's worktree are).
     */
    readonly env?: Readonly<Record<string, string>>;
    /** Aborted when the job is stopped. */
    readonly signal: AbortSignal;
    readonly log: (line: string) => void;
    readonly status: (line: string) => void;
    /** The worker's secrets, by name. */
    readonly secrets: Readonly<Record<string, string>>;
    /** Scripts: told the exit code once the script exits. */
    readonly onExitCode?: (code: number) => void;
    /** Scripts: told how the script ran (its command, exit code, output's tail) once it ended. */
    readonly onScript?: (run: ScriptRun) => void;
}

/** How a script ran, for the job's run log (a `script` entry without its `kind`). */
export interface ScriptRun {
    readonly at: string;
    readonly name: string;
    readonly command: string;
    readonly exitCode: number | null;
    readonly durationMs: number;
    readonly stdout: string;
    readonly stderr: string;
    readonly truncated: boolean;
    readonly stdoutLines: number;
    readonly stderrLines: number;
}

/** An input's value as text: a string as it is, anything else as JSON. */
export function inputText(value: unknown): string {
    if (value === undefined || value === null) return '';
    return typeof value === 'string' ? value : JSON.stringify(value);
}
