import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
    claudeCommandArgs,
    jobOutputJsonSchema,
    MAX_JOB_NOTES_LENGTH,
    type AgentJobSpec,
    type JobTool,
    type OutputData,
    type WorkerJob,
} from '@landed/contracts';
import { childEnv, runChild } from '../../shared/child-process';
import type { BlockResult } from '../block-result';
import { runHttpBlock } from '../http-block';
import type { JobContext, JobOutcome } from '../job-context';
import { runScriptBlock } from '../script-block';
import { LANDED_FOLDER } from '../workspace';
import { ClaudeStream, type ClaudeResult } from './claude-stream';
import { agentPrompt } from './prompt';
import { writeRunFolder } from './run-folder';
import { ToolsEndpoint, type AskPersonInput } from './tools-endpoint';

// Runs an agent job: writes its run folder, serves its tools, runs `claude -p` in the
// ticket's branch folder with no shell, streams what it does to the job's log, and finishes
// with the output it picked, or fails with why.

/** A prompt longer than this goes on stdin: one argument may hold at most 128 KiB. */
const MAX_PROMPT_ARGUMENT_BYTES = 100_000;
/** How often the job's state is read while a person is asked, in milliseconds. */
const ANSWER_POLL_MS = 5_000;

const sleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
    });

/** The command line as the log shows it: the prompt and the schema by their size only. */
function shownCommand(args: readonly string[], prompt: string): string {
    const shown = args.map((arg, index) => {
        if (arg === prompt) return `<prompt, ${prompt.length} characters>`;
        if (args[index - 1] === '--json-schema') return '<outputs schema>';
        return /^[\w./:@=+,-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
    });
    return `$ claude ${shown.join(' ')}`;
}

/** The answer checked against the block's outputs: one output, and all its fields. */
function checkAnswer(
    spec: AgentJobSpec,
    answer: unknown,
): { output: string; data: OutputData; notes: string | null } | { error: string } {
    if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) {
        return { error: 'The agent finished without a structured answer.' };
    }
    const record = answer as Record<string, unknown>;
    const output = spec.outputs.find(({ key }) => key === record['output']);
    if (output === undefined) {
        return {
            error: `The agent answered with the output "${String(record['output'])}", which is not one of: ${spec.outputs.map(({ key }) => key).join(', ')}.`,
        };
    }
    const given =
        typeof record['data'] === 'object' && record['data'] !== null
            ? (record['data'] as Record<string, unknown>)
            : {};
    const data: OutputData = {};
    const missing: string[] = [];
    for (const field of output.fields) {
        const value = given[field.name];
        if (value === undefined || value === null || value === '') missing.push(field.name);
        else data[field.name] = typeof value === 'string' ? value : JSON.stringify(value);
    }
    if (missing.length > 0) {
        return {
            error: `The agent picked "${output.key}" without its field${missing.length > 1 ? 's' : ''} ${missing.join(', ')}.`,
        };
    }
    const notes = typeof record['notes'] === 'string' ? record['notes'].trim() : '';
    return {
        output: output.key,
        data,
        notes: notes === '' ? null : notes.slice(0, MAX_JOB_NOTES_LENGTH),
    };
}

/** Why a run that gave no usable answer failed, in plain words. */
function failureOf(spec: AgentJobSpec, result: ClaudeResult): string {
    switch (result.subtype) {
        case 'error_max_turns':
            return `The agent reached its limit of ${spec.limits.maxTurns} turns before it finished.`;
        case 'error_max_budget_usd':
            return `The agent reached its spend limit of $${spec.limits.maxSpendUsd.toFixed(2)} before it finished.`;
        case 'error_max_structured_output_retries':
            return "The agent could not give an answer that matches the block's outputs.";
        default: {
            const why = [...result.errors, result.resultText ?? ''].filter(
                (line) => line.trim() !== '',
            );
            return `The agent run failed (${result.subtype})${why.length > 0 ? `: ${why.join(' · ')}` : '.'}`;
        }
    }
}

export async function runAgentJob(
    context: JobContext,
    job: WorkerJob,
    spec: AgentJobSpec,
): Promise<JobOutcome> {
    const { reporter, signal, workspace } = context;
    const runPath = join(workspace.worktree, LANDED_FOLDER, `run-${job.id}`);
    const stream = new ClaudeStream({
        log: (line) => reporter.log(line),
        status: (line) => reporter.status(line),
    });

    const runBlock = (tool: JobTool, args: Record<string, unknown>): Promise<BlockResult> => {
        const label = tool.block.name;
        reporter.log(`→ ${label} (block tool)`);
        const blockContext = {
            cwd: workspace.cwd,
            signal,
            secrets: context.secrets,
            log: (line: string) => reporter.log(`  [${label}] ${line}`),
            status: (line: string) => reporter.status(`${label} · ${line}`),
        };
        return tool.block.kind === 'http'
            ? runHttpBlock(tool.block, args, blockContext)
            : runScriptBlock(tool.block, args, blockContext);
    };

    const askPerson = async (input: AskPersonInput): Promise<string> => {
        reporter.log(`? Asks a person: ${input.question}`);
        reporter.status('Waiting for a person to answer');
        await reporter.flush();
        const { questionId } = await context.retry(() =>
            context.api.askQuestion(
                job.id,
                {
                    question: input.question,
                    suggestions: input.suggestions,
                    sessionId: stream.sessionId,
                },
                signal,
            ),
        );
        while (!signal.aborted) {
            await sleep(ANSWER_POLL_MS, signal);
            if (signal.aborted) break;
            const state = await context.api.jobState(job.id, signal).catch(() => null);
            if (state === null) continue;
            if (state.cancelled) {
                context.cancel();
                break;
            }
            if (state.answer !== null && state.answer.questionId === questionId) {
                reporter.log(`✓ ${state.answer.answeredBy} answered: ${state.answer.text}`);
                reporter.status('Back at work');
                return `${state.answer.answeredBy} answered:\n\n${state.answer.text}`;
            }
        }
        throw new Error('The job was stopped before the person answered.');
    };

    const endpoint = new ToolsEndpoint(spec.tools, { runBlock, askPerson });
    try {
        const tools = await endpoint.start();
        reporter.status('Packing the agent');
        const folder = await writeRunFolder(runPath, job.id, spec, tools);
        const prompt = agentPrompt(job, spec);
        const onStdin = Buffer.byteLength(prompt) > MAX_PROMPT_ARGUMENT_BYTES;
        const args = claudeCommandArgs(
            spec.agent,
            onStdin ? null : prompt,
            spec.tools.map(({ toolName }) => toolName),
            {
                pluginDir: folder.pluginDir,
                mcpConfig: folder.mcpConfig,
                jsonSchema: JSON.stringify(jobOutputJsonSchema(spec.outputs)),
            },
        );
        reporter.log(shownCommand(args, prompt));
        reporter.status(`Starting ${spec.agent.name}`);

        const stderr: string[] = [];
        const exit = await runChild('claude', args, {
            cwd: workspace.cwd,
            env: childEnv({
                // An "Ask a person" call waits for as long as the person takes.
                CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '0',
                CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0',
            }),
            signal,
            stdin: onStdin ? prompt : '',
            onStdoutLine: (line) => stream.line(line),
            onStderrLine: (line) => {
                stderr.push(line);
                if (stderr.length > 40) stderr.shift();
                reporter.log(line);
            },
        });

        if (exit.startError !== null) {
            return {
                kind: 'fail',
                failure: {
                    error:
                        exit.startError.code === 'ENOENT'
                            ? 'claude not found on PATH — install Claude Code on this worker.'
                            : `Could not start claude: ${exit.startError.message}`,
                },
            };
        }
        if (exit.stopped) return { kind: 'fail', failure: { error: 'The job was stopped.' } };

        const result = stream.result;
        if (result === null) {
            const tail = [...stderr, ...stream.otherLines].slice(-5).join(' · ');
            return {
                kind: 'fail',
                failure: {
                    error: `claude exited with ${exit.code === null ? `signal ${exit.signal ?? '?'}` : `code ${exit.code}`} before it finished${tail ? `: ${tail}` : '.'}`,
                },
            };
        }
        const spent = { costUsd: result.costUsd, turns: result.turns };
        reporter.log(
            `Run over: ${result.subtype}, ${result.turns ?? '?'} turns, $${(result.costUsd ?? 0).toFixed(2)}`,
        );
        if (result.isError || result.subtype !== 'success') {
            return { kind: 'fail', failure: { error: failureOf(spec, result), ...spent } };
        }
        const answer = checkAnswer(spec, result.structuredOutput);
        if ('error' in answer) {
            return {
                kind: 'fail',
                failure: { error: `Invalid output: ${answer.error}`, ...spent },
            };
        }
        const label = spec.outputs.find(({ key }) => key === answer.output)?.label ?? answer.output;
        reporter.log(`Output: ${label}`);
        return {
            kind: 'finish',
            finish: {
                output: answer.output,
                data: answer.data,
                notes: answer.notes,
                sessionId: result.sessionId,
                ...spent,
            },
        };
    } finally {
        await endpoint.close();
        await rm(runPath, { recursive: true, force: true });
    }
}
