import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import {
    ASK_PERSON_TOOL,
    CHAT_DONE_OUTPUT,
    claudeCommandArgs,
    MAX_CHAT_ANSWER_LENGTH,
    MAX_CHAT_STEPS,
    READ_MEMORY_TOOL,
    SAVE_MEMORY_TOOL,
    deniedTestToolNames,
    SEARCH_MEMORY_TOOL,
    type AgentJobSpec,
    type Block,
    type ChatFinish,
    type ChatJobSpec,
    type ChatStep,
    type ChatStepKind,
    type JobMemoryContext,
    type WorkerJob,
} from '@landed/contracts';
import { MachineTestsSync } from '../tests/machine-tests';
import { testSecretsEnv } from '../tests/test-secrets';
import { WorkerTestTools, testToolNamesOf } from '../tests/test-tools';
import { testsSection } from '../tests/tests-prompt';
import { childEnv, runChild } from '../../shared/child-process';
import { failedResult, type BlockResult } from '../block-result';
import { runHttpBlock } from '../http-block';
import type { JobContext, JobOutcome } from '../job-context';
import { runMcpBlock } from '../mcp-block';
import { runScriptBlock } from '../script-block';
import { landedHome } from '../workspace';
import { MaxTimeClock } from '../agent/max-time';
import { memorySection } from '../agent/prompt';
import { loadMemory } from '../agent/run-agent';
import {
    agentToolNamesOf,
    runMcpAccessOf,
    withMcpNotes,
    withThisWorkersMcpTools,
    runMcpServersOf,
    writeRunFolder,
} from '../agent/run-folder';
import { withToolListsInFile } from '../agent/long-args';
import {
    ToolsEndpoint,
    type AskPersonInput,
    type MemoryHandlers,
    type ToolAnswer,
} from '../agent/tools-endpoint';
import { hostname } from 'node:os';
import { workerNameOr } from '../../shared/worker-identity';
import { skillNeedSources, withNeededMcpServers } from '../agent/mcp-needs';
import { ChatStream } from './chat-stream';

// One message of a chat with an agent (the Chats page): the agent as a pipeline step would run
// it — its plugin with its skills and instructions, its block tools, `ask_person` and the memory
// tools, its access and internet, `--permission-mode dontAsk` and its allowed tools — but with a
// free answer (no output schema) that streams back as the chat's text, and its tool calls as the
// chat's steps. The first message starts a session; the next ones `--resume` it in the same
// folder, and a resume that fails starts a new session with the conversation so far. With a
// project, a read-only agent works in the primary repository's own folder (the others with
// `--add-dir`); an agent that may edit or run commands works in the chat's scratch copy
// `<landed home>/chats/<id>/<repo>` (a local clone with no remote: no branch of the person's
// repository, no push). Without a project it works in `<landed home>/chats/<id>/`.

/** How often the answer so far is sent while it streams in, in milliseconds. */
const STREAM_EVERY_MS = 500;
/** How often the job's state is read while the person is asked, in milliseconds. */
const ANSWER_POLL_MS = 2_000;

const sleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
    });

/** The chat's own folder on this worker. */
const chatFolderOf = (chat: ChatJobSpec): string =>
    join(landedHome(), 'chats', chat.conversationId);

async function exists(path: string): Promise<boolean> {
    return (await stat(path).catch(() => null)) !== null;
}

/**
 * Where the message runs: the chat's folder, the project's primary repository (read only), or
 * the chat's scratch copies of its repositories, made on the first message.
 */
async function chatFolders(
    job: WorkerJob,
    chat: ChatJobSpec,
    log: (line: string) => void,
    signal: AbortSignal,
): Promise<{ cwd: string; addDirs: string[]; repos: { key: string; cwd: string }[] }> {
    const own = chatFolderOf(chat);
    await mkdir(own, { recursive: true, mode: 0o700 });
    const repos = [...(job.project?.repositories ?? [])].sort(
        (a, b) => Number(b.primary) - Number(a.primary),
    );
    if (repos.length === 0) return { cwd: own, addDirs: [], repos: [] };
    if (!chat.editCode) {
        const folders = repos.map((repo) => ({ key: repo.key, cwd: repo.folder }));
        return {
            cwd: folders[0]?.cwd ?? own,
            addDirs: folders.slice(1).map(({ cwd }) => cwd),
            repos: folders,
        };
    }
    const copies: { key: string; cwd: string }[] = [];
    for (const repo of repos) {
        const copy = join(own, repo.key);
        if (!(await exists(copy))) {
            log(`Making the chat's scratch copy of ${repo.key} from ${repo.mainBranch}`);
            const cloned = await runChild(
                'git',
                [
                    'clone',
                    '--quiet',
                    '--local',
                    '--no-tags',
                    '--branch',
                    repo.mainBranch,
                    repo.folder,
                    copy,
                ],
                { cwd: own, env: childEnv({}), signal, stdin: '' },
            );
            if (cloned.code !== 0) {
                throw new Error(
                    `Could not copy ${repo.key} (${repo.folder}) into the chat's scratch folder.`,
                );
            }
            // No remote: nothing in the copy can be pushed anywhere.
            await runChild('git', ['remote', 'remove', 'origin'], {
                cwd: copy,
                env: childEnv({}),
                signal,
                stdin: '',
            });
        }
        copies.push({ key: repo.key, cwd: copy });
    }
    return {
        cwd: copies[0]?.cwd ?? own,
        addDirs: copies.slice(1).map(({ cwd }) => cwd),
        repos: copies,
    };
}

/** The first prompt of a session: where it is, what it may do, its memory, the message. */
function chatStartPrompt(
    job: WorkerJob,
    chat: ChatJobSpec,
    where: { cwd: string; repos: { key: string; cwd: string }[] },
    memory: JobMemoryContext | null,
    earlier: boolean,
): string {
    const parts = [
        '# A chat in Landed',
        'A person of the team talks with you directly, outside any pipeline: no ticket, no branch, no pull request. Answer their messages in Markdown, short and concrete. Use tables to compare and link your sources.',
        'When you cannot go on without a decision only they can make, call ask_person; they answer in this chat.',
    ];
    if (where.repos.length === 0) {
        parts.push('You have no code in this chat; your working folder is a scratch folder.');
    } else if (chat.editCode) {
        parts.push(
            `## Code\n\nYou work in the chat's own scratch copies of the repositories (${where.repos.map(({ key, cwd }) => `${key}: ${cwd}`).join(', ')}). You may change files there to try things out; nothing is committed, pushed or opened as a pull request, and the person's own folders stay as they are.`,
        );
    } else {
        parts.push(
            `## Code\n\nYou may READ the project's repositories (${where.repos.map(({ key, cwd }) => `${key}: ${cwd}`).join(', ')}). Never change a file.`,
        );
    }
    parts.push(...memorySection(memory));
    if (earlier && chat.summary.length > 0) {
        parts.push(
            '## The conversation so far',
            'You talked before in an earlier session, which could not be continued here. Oldest first:',
            chat.summary
                .map(({ role, text }) => `${role === 'user' ? 'Person' : 'You'}: ${text}`)
                .join('\n\n'),
        );
    }
    parts.push('## Their message', chat.text);
    void job;
    return parts.join('\n\n');
}

/**
 * The agent file's last section in a chat (read again on every message, a resumed one too):
 * the MCP servers it may use, by name, what they are for and their tools, and what to say when
 * one it needs is missing — never hunt for configuration on disk.
 */
export function chatToolsSection(chat: Pick<ChatJobSpec, 'mcpServers'>): string {
    const lines = ['## Tools in this chat', ''];
    if (chat.mcpServers.length === 0) {
        lines.push(
            "No MCP server is attached to this chat: besides your own tools you have only Landed's (`mcp__landed__…`).",
        );
    } else {
        lines.push('You may use these MCP servers; their tools are `mcp__<server>__<tool>`:', '');
        for (const server of chat.mcpServers) {
            const about = server.description.replace(/\s+/g, ' ').trim();
            const tools = server.tools === null ? 'every tool it has' : server.tools.join(', ');
            lines.push(
                `- **${server.name}**${about === '' ? '' : ` — ${about}`} (tools: ${tools})`,
            );
        }
    }
    lines.push(
        '',
        "When a tool or an MCP server you need is not available here, do not look for MCP configuration, tokens or credentials on disk (no ~/.claude.json, .mcp.json or env files) and do not start a server yourself. Say which one is missing and ask the person to attach it in the chat's Tools panel (Context › Tools › Add MCP server); it is available from their next message.",
    );
    lines.push(
        '',
        '## Skills and agents',
        '',
        "You cannot change the person's skills or agents from this chat: not Landed's, not a machine's (~/.claude/skills, ~/.claude/agents) and not a repository's. Your skills are a temporary copy that is thrown away after the message, and ~/.claude is outside what you may write. Never edit or write those files, never write a copy of one into your folder as if it were the real one, and never say one was updated. When the person asks to change one, give the new text and say where it is changed: a Landed skill on its page in Library › Skills (Edit); a machine's skill or agent through Ask AI (a proposal applied on that worker); a repository's through a pull request from its page in Library (Edit).",
    );
    return lines.join('\n');
}

/** A tool call, as one step of the chat. */
export function stepOf(name: string, input: unknown, cwd: string): ChatStep | null {
    const record =
        typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
    const text = (key: string): string => {
        const value = record[key];
        return typeof value === 'string' ? value : '';
    };
    const path = (value: string): string => {
        if (value === '' || !isAbsolute(value)) return value;
        const inside = relative(cwd, value);
        return inside.startsWith('..') ? value : inside;
    };
    const at = new Date().toISOString();
    const step = (kind: ChatStepKind, label: string): ChatStep => ({
        kind,
        tool: name,
        label: label.slice(0, 500),
        draft: null,
        at,
    });
    switch (name) {
        case 'Read':
            return step('read', path(text('file_path')));
        case 'Grep':
            return step('search', text('pattern'));
        case 'Glob':
            return step('search', text('pattern'));
        case 'WebSearch':
            return step('webSearch', text('query'));
        case 'WebFetch': {
            const url = text('url');
            try {
                return step('webFetch', new URL(url).host);
            } catch {
                return step('webFetch', url);
            }
        }
        case 'Edit':
        case 'Write':
        case 'MultiEdit':
            return step('edit', path(text('file_path')));
        case 'Bash':
            return step('command', text('command'));
        case READ_MEMORY_TOOL:
            return step('memoryRead', text('name'));
        case SEARCH_MEMORY_TOOL:
            return step('memorySearch', text('query'));
        // A saved memory is a step once it is saved; a question is the chat's question card.
        case SAVE_MEMORY_TOOL:
        case ASK_PERSON_TOOL:
        case 'Skill':
        case 'StructuredOutput':
            return null;
        default:
            return step('tool', name.replace(/^mcp__[^_]+__/, ''));
    }
}

/** Whether a run that should have resumed a session could not: no answer, or an early error. */
const resumeFailed = (stream: ChatStream): boolean => {
    const result = stream.result;
    return result === null || (result.isError && (result.turns ?? 0) <= 1 && stream.text === '');
};

/** Why a run gave no full answer, in plain words. */
function failureOf(spec: AgentJobSpec, stream: ChatStream): string {
    const result = stream.result;
    if (result === null) return 'The agent stopped before it answered.';
    switch (result.subtype) {
        case 'error_max_turns':
            return `The agent reached its limit of ${spec.limits.maxTurns ?? '?'} turns for one message.`;
        case 'error_max_budget_usd':
            return "The chat reached its spend limit. Raise it in the chat's menu to go on.";
        default: {
            const why = [...result.errors, result.resultText ?? ''].filter((l) => l.trim() !== '');
            return `The agent could not answer (${result.subtype})${why.length > 0 ? `: ${why.join(' · ')}` : '.'}`;
        }
    }
}

export async function runAgentChatJob(
    context: JobContext,
    job: WorkerJob,
    jobSpec: AgentJobSpec,
): Promise<JobOutcome> {
    const chat = job.chat;
    if (chat === null) throw new Error('The job has no message to answer.');
    const mcpRepositories = (job.project?.repositories ?? []).map(({ key, folder }) => ({
        key,
        folder,
    }));
    // Servers from workers: this worker's own tool lists (its definitions may differ).
    // The servers its skills say they need (`mcp_servers:` / `mcp__<server>…` in SKILL.md).
    const needing = await withNeededMcpServers(jobSpec, await skillNeedSources(jobSpec, [], []), {
        repositories: mcpRepositories,
        present: [],
        workerName: workerNameOr(hostname()),
        log: (line) => context.reporter.log(line),
        warn: (line) => context.reporter.log(`! ${line}`),
    });
    const spec = await withThisWorkersMcpTools(needing, mcpRepositories, (line) =>
        context.reporter.log(line),
    );
    /** Sentences for the prompt about servers from workers that are not connected here. */
    const mcpNotes: string[] = [];
    const { reporter, signal } = context;
    let text = '';
    let steps: ChatStep[] = [];
    let statusLine: string | null = `${spec.agent.name} is thinking`;
    const clock = new MaxTimeClock(spec.limits.maxMinutes);
    const runSignal = AbortSignal.any([signal, clock.signal]);

    // The answer so far goes to Landed as progress, one report at a time, the latest state.
    let dirty = true;
    let sending: Promise<void> | null = null;
    const sendProgress = async (): Promise<void> => {
        while (dirty && !signal.aborted) {
            dirty = false;
            const progress = {
                text: context.mask(text).slice(0, MAX_CHAT_ANSWER_LENGTH),
                suggestions: [],
                steps: JSON.parse(context.mask(JSON.stringify(steps))) as ChatStep[],
            };
            await context.api
                .jobProgress(
                    job.id,
                    { lines: [], statusLine, chat: progress },
                    AbortSignal.timeout(20_000),
                )
                .catch(() => undefined);
        }
    };
    const flush = (): Promise<void> => {
        if (sending === null) {
            sending = sendProgress().finally(() => {
                sending = null;
            });
        }
        return sending;
    };
    const changed = () => {
        dirty = true;
    };
    const addStep = (step: ChatStep) => {
        steps = [...steps, step].slice(-MAX_CHAT_STEPS);
        changed();
    };
    /** A warning the chat shows above the answer (an MCP server that is not connected). */
    const warn = (line: string) => {
        if (steps.some((one) => one.kind === 'warning' && one.label === line)) return;
        addStep({
            kind: 'warning',
            tool: 'mcp',
            label: line.slice(0, 500),
            draft: null,
            at: new Date().toISOString(),
        });
    };
    const ticker = setInterval(() => {
        if (dirty) void flush();
    }, STREAM_EVERY_MS);

    let stream: ChatStream | null = null;
    const askPerson = async (input: AskPersonInput): Promise<string> => {
        clock.pause();
        try {
            reporter.log(`? Asks: ${input.question}`);
            statusLine = null;
            changed();
            await flush();
            const { questionId } = await context.retry(() =>
                context.api.askQuestion(
                    job.id,
                    {
                        question: input.question,
                        suggestions: input.suggestions,
                        sessionId: stream?.sessionId ?? null,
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
                    statusLine = 'Back at work';
                    changed();
                    return `${state.answer.answeredBy} answered:\n\n${state.answer.text}`;
                }
            }
            throw new Error('The chat was stopped before the person answered.');
        } finally {
            clock.resume();
        }
    };

    const memory = await loadMemory(context, job);
    const memoryHandlers: MemoryHandlers | null =
        memory === null
            ? null
            : {
                  canSave: memory.canSave,
                  needsApproval: memory.needsApproval,
                  read: (name) => context.api.memoryLookup(job.id, 'read', name, signal),
                  search: (query) => context.api.memoryLookup(job.id, 'search', query, signal),
                  save: async (input) => {
                      const answer = await context.api.saveMemory(job.id, input, signal);
                      reporter.log(
                          answer.isError
                              ? `Memory: could not save ${input.name}: ${answer.text}`
                              : `Memory: saved ${input.name}${memory.needsApproval ? ' (draft)' : ''}`,
                      );
                      if (!answer.isError) {
                          addStep({
                              kind: 'memorySave',
                              tool: SAVE_MEMORY_TOOL,
                              label: input.name,
                              draft: memory.needsApproval,
                              at: new Date().toISOString(),
                          });
                      }
                      return answer;
                  },
              };
    const testAccess = spec.tests?.access ?? 'none';
    const memoryToolNames = [
        ...(memory === null
            ? []
            : [
                  READ_MEMORY_TOOL,
                  SEARCH_MEMORY_TOOL,
                  ...(memory.canSave ? [SAVE_MEMORY_TOOL] : []),
              ]),
        // A chat's agent reads, runs and reports Landed's tests.
        ...testToolNamesOf(testAccess),
    ];

    let folders: { cwd: string; addDirs: string[]; repos: { key: string; cwd: string }[] };
    try {
        folders = await chatFolders(job, chat, (line) => reporter.log(line), signal);
    } catch (error) {
        clearInterval(ticker);
        return {
            kind: 'fail',
            failure: { error: error instanceof Error ? error.message : String(error) },
        };
    }

    const runBlock = (
        block: Block,
        args: Readonly<Record<string, unknown>>,
    ): Promise<BlockResult> => {
        reporter.log(`→ ${block.name} (block tool)`);
        const blockContext = {
            cwd: folders.cwd,
            env: {},
            signal: runSignal,
            secrets: context.secrets,
            log: (line: string) => reporter.log(`  [${block.name}] ${line}`),
            status: (line: string) => reporter.status(`${block.name} · ${line}`),
        };
        switch (block.kind) {
            case 'http':
                return runHttpBlock(block, args, blockContext);
            case 'script':
                return runScriptBlock(block, args, blockContext);
            case 'mcp':
                return runMcpBlock(block, args, blockContext);
            case 'subpipeline':
                return Promise.resolve(failedResult('Sub-pipelines do not run in a chat.'));
        }
    };

    const servedTools = spec.tools.filter(({ block }) => block.kind !== 'mcp');
    const endpoint = new ToolsEndpoint(servedTools, [], {
        runBlock: (tool, args) => runBlock(tool.block, args),
        askPerson,
        milestone: async (): Promise<ToolAnswer> => ({ text: 'Noted.', isError: false }),
        memory: memoryHandlers,
        tests:
            testAccess === 'none'
                ? null
                : new WorkerTestTools({
                      api: context.api,
                      jobId: job.id,
                      access: testAccess,
                      signal,
                      cwd: folders.cwd,
                      log: (line) => reporter.log(line),
                      onMachineWrite: () => MachineTestsSync.nudge(),
                  }),
    });
    const testEnv = await testSecretsEnv(context, job.id, spec.tests, signal, (line) =>
        reporter.log(line),
    );
    const runPath = await mkdtemp(join(tmpdir(), 'landed-agent-chat-'));
    try {
        const tools = await endpoint.start();
        const servers = await runMcpServersOf(spec, context.secrets, (line) => reporter.log(line), {
            repositories: mcpRepositories,
            unavailable: ({ line, sentence }) => {
                reporter.log(`! ${line}`);
                warn(line);
                mcpNotes.push(sentence);
            },
        });
        if ('error' in servers) return { kind: 'fail', failure: { error: servers.error } };
        const mcpAccess = runMcpAccessOf(spec);
        const folder = await writeRunFolder(
            runPath,
            job.id,
            {
                ...spec,
                agent: {
                    ...spec.agent,
                    instructions: [
                        spec.agent.instructions.trimEnd(),
                        chatToolsSection(chat),
                        ...testsSection(spec),
                    ].join('\n\n'),
                },
            },
            tools,
            servers,
            (sha256) => context.api.skillBlob(sha256, signal),
            undefined,
            memoryToolNames,
            mcpAccess.agentTools,
        );
        reporter.log(
            `MCP servers: ${chat.mcpServers.map(({ name, fromChat }) => `${name}${fromChat ? ' (chat)' : ''}`).join(', ') || 'none'}`,
        );
        reporter.log(
            `Chat with ${spec.agent.name} in ${folders.cwd}${chat.editCode ? ' (scratch copy)' : ''}; skills: ${spec.skills.map(({ folderName }) => folderName).join(', ') || 'none'}`,
        );

        const runClaude = async (prompt: string, resumeSessionId: string | null) => {
            context.usage.startRun(resumeSessionId !== null);
            const current = new ChatStream({
                onText: (all) => {
                    text = all;
                    statusLine = `${spec.agent.name} is writing`;
                    changed();
                },
                onTool: (name, input) => {
                    const step = stepOf(name, input, folders.cwd);
                    if (step !== null) addStep(step);
                    if (name !== ASK_PERSON_TOOL) {
                        statusLine = step === null ? statusLine : `${step.kind} · ${step.label}`;
                        changed();
                    }
                },
                log: (line) => reporter.log(line),
                warn: (line) => warn(line),
                message: (message) => context.usage.message(message),
            });
            stream = current;
            const args = await withToolListsInFile(
                claudeCommandArgs(
                    { ...spec.agent, ...spec.limits },
                    null,
                    [...agentToolNamesOf(spec, memoryToolNames), ...mcpAccess.allowed],
                    {
                        pluginDir: folder.pluginDir,
                        mcpConfig: folder.mcpConfig,
                        jsonSchema: null,
                        disallowedTools: [...mcpAccess.denied, ...deniedTestToolNames(testAccess)],
                        partialMessages: true,
                        resumeSessionId,
                        addDirs: folders.addDirs,
                    },
                ),
                folder.path,
            );
            reporter.log(`$ claude ${args.join(' ')} < <prompt>`);
            reporter.status(
                resumeSessionId === null ? 'Starting a session' : 'Resuming the session',
            );
            const stderr: string[] = [];
            const exit = await runChild('claude', args, {
                cwd: folders.cwd,
                env: childEnv({
                    ...testEnv,
                    ...(folders.addDirs.length > 0
                        ? { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' }
                        : {}),
                    CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '0',
                    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0',
                }),
                signal: runSignal,
                stdin: prompt,
                onStdoutLine: (line) => current.line(line),
                onStderrLine: (line) => {
                    stderr.push(line);
                    if (stderr.length > 20) stderr.shift();
                    reporter.log(`  ${line}`);
                },
            });
            return { exit, stream: current, stderr };
        };

        clock.start();
        const resuming = chat.resumeSessionId !== null;
        let newSession = false;
        let run = await runClaude(
            resuming
                ? withMcpNotes(chat.text, mcpNotes)
                : withMcpNotes(chatStartPrompt(job, chat, folders, memory, true), mcpNotes),
            chat.resumeSessionId,
        );
        if (run.exit.startError !== null) {
            return {
                kind: 'fail',
                failure: {
                    error:
                        run.exit.startError.code === 'ENOENT'
                            ? 'claude not found on PATH — install Claude Code on this worker.'
                            : `Could not start claude: ${run.exit.startError.message}`,
                },
            };
        }
        let costUsd = run.stream.result?.costUsd ?? null;
        let turns = run.stream.result?.turns ?? null;
        if (!run.exit.stopped && resuming && resumeFailed(run.stream)) {
            reporter.log(
                `↺ Could not resume the session ${chat.resumeSessionId ?? ''}; starting a new one with the conversation so far.`,
            );
            newSession = true;
            text = '';
            changed();
            run = await runClaude(
                withMcpNotes(chatStartPrompt(job, chat, folders, memory, true), mcpNotes),
                null,
            );
            costUsd = (costUsd ?? 0) + (run.stream.result?.costUsd ?? 0);
            turns = (turns ?? 0) + (run.stream.result?.turns ?? 0);
        }
        if (clock.expired) {
            return { kind: 'fail', failure: { error: clock.message, costUsd, turns } };
        }
        if (run.exit.stopped || signal.aborted) {
            return { kind: 'fail', failure: { error: 'Stopped.', costUsd, turns } };
        }
        const result = run.stream.result;
        const sessionId = result?.sessionId ?? run.stream.sessionId;
        if (text === '' && result?.resultText) text = result.resultText;
        statusLine = null;
        changed();
        clearInterval(ticker);
        await flush();
        reporter.log(
            `Answer over: ${result?.subtype ?? 'no result'}, ${turns ?? '?'} turns, $${(costUsd ?? 0).toFixed(4)}, ${steps.length} step(s)`,
        );
        if (result === null || result.isError || result.subtype !== 'success') {
            const tail = run.stderr.slice(-3).join(' · ');
            const error =
                result === null
                    ? `claude exited with ${run.exit.code ?? run.exit.signal ?? 'no code'} before it answered${tail ? `: ${tail}` : '.'}`
                    : failureOf(spec, run.stream);
            return { kind: 'fail', failure: { error, costUsd, turns, sessionId } };
        }
        const finish: ChatFinish = { text, suggestions: [], steps, newSession };
        return {
            kind: 'finish',
            finish: { output: CHAT_DONE_OUTPUT, data: finish, costUsd, turns, sessionId },
        };
    } finally {
        clearInterval(ticker);
        clock.stop();
        await sending;
        await endpoint.close();
        await rm(runPath, { recursive: true, force: true });
    }
}
