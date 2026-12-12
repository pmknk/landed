import { constants } from 'node:fs';
import { access, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, relative, resolve, sep } from 'node:path';
import {
    MAX_RUN_LOG_TEXT_LENGTH,
    scriptInputVariable,
    type OutputData,
    type ScriptBlock,
    type ScriptOutput,
} from '@landed/contracts';
import { childEnv, runChild } from '../shared/child-process';
import { tailOf } from './run-log-recorder';
import { failedResult, inputText, type BlockResult, type BlockRunContext } from './block-result';

// Runs a script block in one of the ticket's repositories (or the ticket's folder): its inputs
// as `LANDED_IN_<NAME>`, the path of a JSON file to write its fields to as `LANDED_OUTPUT`,
// where the ticket's folder and repositories are as `LANDED_TICKET_DIR` and
// `LANDED_REPO_<KEY>`, its time limit, and its output picked by the exit code. Its stdout and
// stderr are the job's log.

/** The interpreter of a file by its extension; null when it is run directly. */
function interpreterOf(file: string): string | null {
    switch (extname(file).toLowerCase()) {
        case '.sh':
        case '.bash':
            return 'bash';
        case '.js':
        case '.mjs':
        case '.cjs':
        case '.ts':
        case '.mts':
            return 'node';
        case '.py':
            return 'python3';
        default:
            return null;
    }
}

/** The program and arguments that run the script, written to `folder` when it is code. */
async function commandOf(
    block: ScriptBlock,
    cwd: string,
    folder: string,
): Promise<{ command: string; args: string[] } | { error: string }> {
    const { language, code, path } = block.script;
    switch (language) {
        case 'bash': {
            const file = join(folder, 'script.sh');
            await writeFile(file, code, { mode: 0o600 });
            return { command: 'bash', args: [file] };
        }
        case 'node': {
            const file = join(folder, 'script.js');
            await writeFile(file, code, { mode: 0o600 });
            return { command: 'node', args: [file] };
        }
        case 'python': {
            const file = join(folder, 'script.py');
            await writeFile(file, code, { mode: 0o600 });
            return { command: 'python3', args: [file] };
        }
        case 'repo-file': {
            const root = await realpath(cwd);
            const file = await realpath(resolve(root, path)).catch(() => null);
            if (file === null) return { error: `${path} does not exist in the ticket's branch.` };
            if (relative(root, file).startsWith(`..${sep}`) || relative(root, file) === '..') {
                return { error: `${path} is outside the ticket's branch folder.` };
            }
            if (!(await stat(file)).isFile()) return { error: `${path} is not a file.` };
            const interpreter = interpreterOf(file);
            if (interpreter !== null) return { command: interpreter, args: [file] };
            const executable = await access(file, constants.X_OK).then(
                () => true,
                () => false,
            );
            if (executable) return { command: file, args: [] };
            return {
                error: `${path} has no known extension (.sh, .js, .py…) and is not executable.`,
            };
        }
    }
}

/** The output picked by an exit code: the exact code first, then `other` (any code not listed). */
export function outputForExitCode(
    outputs: readonly ScriptOutput[],
    code: number,
): ScriptOutput | undefined {
    return (
        outputs.find(({ when }) => when === String(code)) ??
        outputs.find(({ when }) => when === 'other')
    );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

export async function runScriptBlock(
    block: ScriptBlock,
    inputs: Readonly<Record<string, unknown>>,
    context: BlockRunContext,
): Promise<BlockResult> {
    const missing = block.inputs.filter(
        ({ name, required }) => required && inputText(inputs[name]) === '',
    );
    if (missing.length > 0) {
        return failedResult(`Missing input: ${missing.map(({ name }) => name).join(', ')}`);
    }
    const folder = await mkdtemp(join(tmpdir(), 'landed-script-'));
    try {
        const command = await commandOf(block, context.cwd, folder);
        if ('error' in command) return failedResult(command.error);
        const outputFile = join(folder, 'output.json');
        const env = childEnv({
            ...context.env,
            ...Object.fromEntries(
                block.inputs.map(({ name }) => [
                    scriptInputVariable(name),
                    inputText(inputs[name]),
                ]),
            ),
            LANDED_OUTPUT: outputFile,
        });
        const timeout = block.script.timeoutSeconds;
        const shown =
            block.script.language === 'repo-file'
                ? block.script.path
                : `${block.script.language} script`;
        context.status(`Running ${block.name}`);
        context.log(`$ ${shown} (time limit ${timeout} s)`);
        // The run log keeps the tail of each stream and how many lines it had.
        const kept = { stdout: [] as string[], stderr: [] as string[] };
        const counts = { stdout: 0, stderr: 0 };
        const keep = (stream: 'stdout' | 'stderr', line: string) => {
            counts[stream] += 1;
            kept[stream].push(line);
            if (kept[stream].length > 2_000) kept[stream].splice(0, kept[stream].length - 2_000);
        };
        const startedAt = Date.now();
        const exit = await runChild(command.command, command.args, {
            cwd: context.cwd,
            env,
            signal: context.signal,
            timeoutMs: timeout * 1000,
            onStdoutLine: (line) => {
                keep('stdout', line);
                context.log(line);
            },
            onStderrLine: (line) => {
                keep('stderr', line);
                context.log(line);
            },
        });
        const stdout = tailOf(kept.stdout, MAX_RUN_LOG_TEXT_LENGTH / 2);
        const stderr = tailOf(kept.stderr, MAX_RUN_LOG_TEXT_LENGTH / 2);
        context.onScript?.({
            at: new Date(startedAt).toISOString(),
            name: block.name,
            command: shown,
            exitCode:
                exit.startError === null && !exit.stopped && !exit.timedOut
                    ? (exit.code ?? 128)
                    : null,
            durationMs: Date.now() - startedAt,
            stdout: stdout.text,
            stderr: stderr.text,
            truncated:
                stdout.truncated ||
                stderr.truncated ||
                counts.stdout > kept.stdout.length ||
                counts.stderr > kept.stderr.length,
            stdoutLines: counts.stdout,
            stderrLines: counts.stderr,
        });
        if (exit.startError !== null) {
            return failedResult(
                exit.startError.code === 'ENOENT'
                    ? `${command.command} not found on PATH — install it on this worker.`
                    : `Could not start the script: ${exit.startError.message}`,
            );
        }
        if (exit.stopped) return failedResult('The job was stopped.');
        if (exit.timedOut) {
            context.log(`✗ Timed out after ${timeout} s`);
            return failedResult(`Timed out after ${timeout} s.`);
        }
        const code = exit.code ?? 128;
        context.onExitCode?.(code);
        context.log(`Exit code ${code}${exit.signal ? ` (${exit.signal})` : ''}`);
        const output = outputForExitCode(block.outputs, code);
        if (output === undefined) {
            return failedResult(`The script exited with code ${code}, which picks no output.`);
        }
        let written: unknown = {};
        if (output.fields.length > 0) {
            let text: string;
            try {
                text = await readFile(outputFile, 'utf8');
            } catch {
                return failedResult(
                    `The script wrote no JSON to $LANDED_OUTPUT, so ${output.label} has no ${output.fields[0]?.name ?? 'fields'}.`,
                );
            }
            try {
                written = JSON.parse(text);
            } catch {
                return failedResult('What the script wrote to $LANDED_OUTPUT is not JSON.');
            }
            if (!isRecord(written)) {
                return failedResult(
                    'What the script wrote to $LANDED_OUTPUT is not a JSON object.',
                );
            }
        }
        const data: OutputData = {};
        for (const field of output.fields) {
            const value = isRecord(written) ? written[field.source] : undefined;
            if (value === undefined || value === null) {
                return failedResult(
                    `The script's JSON has no "${field.source}" for ${field.name}.`,
                );
            }
            data[field.name] = value as OutputData[string];
        }
        context.log(`Output: ${output.label}`);
        return { output: output.key, data };
    } finally {
        await rm(folder, { recursive: true, force: true });
    }
}
