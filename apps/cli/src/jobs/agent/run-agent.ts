import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
    CHECK_ANSWER_INPUT,
    CHECKPOINT_COMMIT_MESSAGE,
    CREATE_SUB_TICKETS_TOOL,
    claudeCommandArgs,
    mcpFilterSummary,
    FAILED_OUTPUT_KEY,
    jobOutputJsonSchema,
    MAX_JOB_NOTES_LENGTH,
    milestoneRefsIn,
    MILESTONE_REF_PREFIX,
    READ_MEMORY_TOOL,
    REPO_SKILLS_DIR,
    SAVE_MEMORY_TOOL,
    SEARCH_MEMORY_TOOL,
    repoPathOf,
    SKILL_FILE_NAME,
    UPDATE_TICKET_TOOL,
    deniedTestToolNames,
    type AgentJobSpec,
    type Block,
    type CreateSubTicketsInput,
    type UpdateTicketToolInput,
    type JobAgentUpdate,
    type JobMemoryContext,
    type JobMilestone,
    type JobRule,
    type JobTool,
    type OutputData,
    type WorkerJob,
} from '@landed/contracts';
import { childEnv, runChild } from '../../shared/child-process';
import type { BlockResult, ScriptRun } from '../block-result';
import { failedResult } from '../block-result';
import { commitPending } from '../commit';
import { runHttpBlock } from '../http-block';
import type { JobContext, JobOutcome } from '../job-context';
import { runMcpBlock } from '../mcp-block';
import { runScriptBlock } from '../script-block';
import { copySkillFolder, isFolder } from '../skill-folders';
import { LANDED_FOLDER, workspaceEnv, type RepoWorktree } from '../workspace';
import { ClaudeStream, type ClaudeResult } from './claude-stream';
import { agentPrompt, checkRetryPrompt, resumePrompt } from './prompt';
import { MachineTestsSync } from '../tests/machine-tests';
import { WorkerTestTools, testToolNamesOf } from '../tests/test-tools';
import { testSecretsEnv } from '../tests/test-secrets';
import { MaxTimeClock } from './max-time';
import {
    agentToolNamesOf,
    runMcpAccessOf,
    withMcpNotes,
    withThisWorkersMcpTools,
    runMcpServersOf,
    workerSourcesOf,
    writeRunFolder,
    type RunFolder,
} from './run-folder';
import type { ClaudeMcpServer } from '../../mcp/claude-mcp-config';
import { loadRepoAgent, type LoadedRepoAgent } from './repo-agent';
import { withToolListsInFile } from './long-args';
import { skillNeedSources, withNeededMcpServers, type McpNeedSource } from './mcp-needs';
import { copyMachineSkills, loadMachineAgent, type LoadedMachineAgent } from './machine-agent';
import { hostname } from 'node:os';
import { workerNameOr } from '../../shared/worker-identity';
import {
    ToolsEndpoint,
    type AskPersonInput,
    type MemoryHandlers,
    type ToolAnswer,
} from './tools-endpoint';

// Runs an agent job: writes its run folder, serves its tools and milestones, runs `claude -p`
// in the ticket's branch folder with no shell, streams what it does to the job's log, checks
// its answer before it hands off (sending a failed check back to the same session with
// `--resume`, up to its tries), and finishes with the output it picked, or fails with why.
// Its max time is kept here: the clock stops while it waits for a person's answer, and when it
// runs out the `claude` process group is stopped and the job fails.

/** How often the job's state is read while a person is asked, in milliseconds. */
const ANSWER_POLL_MS = 5_000;
/** How often a child run is looked at while the agent waits for it, in milliseconds. */
const CHILD_RUN_POLL_MS = 1_000;

const sleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
    });

/** One skill as the run's skills event and log line show it. */
interface SkillShown {
    name: string;
    repositoryKey: string | null;
    branch: string | null;
    /** A machine skill: the worker it came from. */
    worker: string | null;
    missing: boolean;
}

/** The skills a machine or repository agent's file names, as they were found. */
type FileAgentSkills = { readonly skills: LoadedRepoAgent['fileSkills'] } & (
    | { readonly kind: 'machine'; readonly worker: string }
    | { readonly kind: 'repo'; readonly repositoryKey: string; readonly branch: string }
);

/** `review (Landed)`, `jira (machine · box)`, `lint (web @ landed/WEB-1) — not found`. */
const skillShownText = ({ name, repositoryKey, branch, worker, missing }: SkillShown): string => {
    const where =
        worker !== null
            ? `machine · ${worker}`
            : repositoryKey !== null
              ? `${repositoryKey} @ ${branch ?? ''}`
              : 'Landed';
    return `${name} (${where})${missing ? ' — not found' : ''}`;
};

/**
 * Copies the agent's Repo skills into the run's plugin from the ticket's worktree of their
 * repository, and logs which skills the run has. A Repo skill whose repository the step does
 * not work in is left out (a debug line); one the ticket's branch does not have is logged and
 * left out. With `useRepositorySkills` on, `claude` loads every skill of the step's
 * repositories itself, so none is copied twice.
 */
async function addRepoSkills(
    context: JobContext,
    spec: AgentJobSpec,
    repos: readonly RepoWorktree[],
    skillsDir: string,
    fileAgent: FileAgentSkills | null,
): Promise<void> {
    const { reporter } = context;
    const shown: SkillShown[] = spec.skills.map((skill) => ({
        name: skill.folderName,
        repositoryKey: null,
        branch: null,
        worker: null,
        missing: false,
    }));
    // A machine or repository agent's own skills (its file's `skills:`), as they were found.
    for (const { folder, path } of fileAgent?.skills ?? []) {
        if (shown.some(({ name }) => name === folder)) continue;
        shown.push(
            fileAgent?.kind === 'machine'
                ? {
                      name: folder,
                      repositoryKey: null,
                      branch: null,
                      worker: fileAgent.worker,
                      missing: path === null,
                  }
                : {
                      name: folder,
                      repositoryKey: fileAgent?.repositoryKey ?? null,
                      branch: fileAgent?.branch ?? null,
                      worker: null,
                      missing: path === null,
                  },
        );
    }
    const repositorySkills = spec.agent.useRepositorySkills && repos.length > 0;
    const landedFolders = new Set(spec.skills.map((skill) => skill.folderName));
    for (const { repositoryKey, folder } of spec.repoSkills) {
        const repo = repos.find((one) => one.repository.key === repositoryKey);
        if (repo === undefined) {
            reporter.debug(
                `Skill ${folder} of ${repositoryKey} left out: the step does not use ${repositoryKey}`,
            );
            continue;
        }
        const from = join(repo.cwd, REPO_SKILLS_DIR, folder);
        if (!(await isFolder(from)) || !(await isFile(join(from, SKILL_FILE_NAME)))) {
            reporter.log(`Skill ${folder} not found in ${repositoryKey} at ${repo.branch}`);
            shown.push({
                name: folder,
                repositoryKey,
                branch: repo.branch,
                worker: null,
                missing: true,
            });
            continue;
        }
        if (!shown.some((one) => one.name === folder && one.repositoryKey === repositoryKey)) {
            shown.push({
                name: folder,
                repositoryKey,
                branch: repo.branch,
                worker: null,
                missing: false,
            });
        }
        if (repositorySkills) continue;
        if (landedFolders.has(folder)) {
            reporter.log(
                `Skill ${folder} of ${repositoryKey} left out: a Landed skill of the agent has the same folder name`,
            );
            continue;
        }
        await copySkillFolder(from, join(skillsDir, folder));
        landedFolders.add(folder);
    }
    if (shown.length > 0 || repositorySkills) {
        const text = shown.map(skillShownText).join(', ');
        reporter.log(
            `Skills: ${text || 'none'}${repositorySkills ? " — and every skill of the step's repositories" : ''}`,
        );
        reporter.event({
            type: 'skills',
            at: new Date().toISOString(),
            skills: shown.slice(0, 100),
            repositorySkills,
        });
    }
}

/**
 * Logs which instructions the run has: each Landed instruction (written into the agent file
 * with its instructions), and each Repo instruction checked in the ticket's worktree of its
 * repository. Claude Code loads a repository's `CLAUDE.md` and `.claude/rules/` itself — the
 * working folder's, and each `--add-dir`'s with CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD —
 * so none is added twice. A Repo instruction whose repository the step does not work in is
 * left out (a debug line); one the branch does not have is logged as not found.
 */
async function logInstructions(
    context: JobContext,
    spec: AgentJobSpec,
    repos: readonly RepoWorktree[],
): Promise<void> {
    const { reporter } = context;
    const shown: {
        name: string;
        repositoryKey: string | null;
        branch: string | null;
        missing: boolean;
    }[] = spec.instructions.map(({ name }) => ({
        name,
        repositoryKey: null,
        branch: null,
        missing: false,
    }));
    for (const { repositoryKey, name } of spec.repoInstructions) {
        const repo = repos.find((one) => one.repository.key === repositoryKey);
        if (repo === undefined) {
            reporter.debug(
                `Instruction ${name} of ${repositoryKey} left out: the step does not use ${repositoryKey}`,
            );
            continue;
        }
        const path = repoPathOf({ kind: 'instruction', name });
        const missing = !(await isFile(join(repo.cwd, path)));
        if (missing)
            reporter.log(`Instruction ${path} not found in ${repositoryKey} at ${repo.branch}`);
        shown.push({ name, repositoryKey, branch: repo.branch, missing });
    }
    if (shown.length === 0) return;
    const text = shown
        .map(({ name, repositoryKey, branch, missing }) =>
            repositoryKey === null
                ? `${name} (Landed)`
                : `${name} (${repositoryKey} @ ${branch ?? ''})${missing ? ' — not found' : ''}`,
        )
        .join(', ');
    reporter.log(`Instructions: ${text}`);
    reporter.event({
        type: 'instructions',
        at: new Date().toISOString(),
        instructions: shown.slice(0, 100),
    });
}

/** Whether a path is a regular file (following a link). */
async function isFile(path: string): Promise<boolean> {
    const info = await stat(path).catch(() => null);
    return info?.isFile() ?? false;
}

/**
 * The command line as the log shows it: the schema by name, and the prompt, which always goes on
 * stdin (a handoff's prompt carries the previous step's output: as an argument it would pass
 * Windows' 32,767-character command line), by its size.
 */
function shownCommand(args: readonly string[], prompt: string): string {
    const shown = args.map((arg, index) => {
        if (args[index - 1] === '--json-schema') return '<outputs schema>';
        return /^[\w./:@=+,-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
    });
    return `$ claude ${shown.join(' ')} < <prompt, ${prompt.length} characters>`;
}

/** The answer the agent gave, read against the block's outputs. */
type Answer = { output: string; data: OutputData; notes: string | null };

/** The answer checked against the block's outputs: one output, and all its fields. */
function checkAnswer(spec: AgentJobSpec, answer: unknown): Answer | { error: string } {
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
            return spec.limits.maxTurns === null
                ? 'The agent reached its turn limit before it finished.'
                : `The agent reached its limit of ${spec.limits.maxTurns} turns before it finished.`;
        case 'error_max_budget_usd':
            return spec.limits.maxSpendUsd === null
                ? 'The agent reached its spend limit before it finished.'
                : `The agent reached its spend limit of $${spec.limits.maxSpendUsd.toFixed(2)} before it finished.`;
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

/** A text with every `@milestone.<field>` replaced by the milestone's value. */
function fillMilestone(text: string, data: Readonly<Record<string, string>>): string {
    let filled = text;
    for (const field of milestoneRefsIn(text)) {
        filled = filled.split(`${MILESTONE_REF_PREFIX}${field}`).join(data[field] ?? '');
    }
    return filled;
}

/** `sha=abc123, file=src/a.ts`, as the log and the timeline show a milestone's fields. */
const fieldsText = (data: Readonly<Record<string, string>>): string =>
    Object.entries(data)
        .map(([name, value]) => `${name}=${value.length > 80 ? `${value.slice(0, 79)}…` : value}`)
        .join(', ');

/** Whether a run that should have resumed a session could not: no answer, or an early error. */
const resumeFailed = (result: ClaudeResult | null): boolean =>
    result === null || (result.isError && (result.turns ?? 0) <= 1);

export async function runAgentJob(
    context: JobContext,
    job: WorkerJob,
    jobSpec: AgentJobSpec,
): Promise<JobOutcome> {
    const { reporter, signal, workspace } = context;
    // It starts in the primary repository's worktree, or the first chosen one (the ticket's
    // scratch folder without repositories), and may read and edit the other chosen ones
    // (`--add-dir`), whose `.claude/skills` load too.
    const repos = workspace.repos;
    // A repository agent is read from the ticket's branch first; the run goes as a Landed
    // agent's does, with the file's agent and the tools it may have.
    let spec = jobSpec;
    let allowedTools: readonly string[] | undefined;
    /** A repository agent's `.mcp.json` servers, when its repository allows them. */
    let repoMcp: readonly ClaudeMcpServer[] = [];
    /** The loaded agent file, for the MCP servers it says it needs. */
    let agentNeeds: McpNeedSource | null = null;
    /** A machine or repository agent's own skills (`skills:` in its file), for the run's log. */
    let fileAgent: FileAgentSkills | null = null;
    if (jobSpec.repoAgent !== null) {
        const loaded = await loadRepoAgent(jobSpec, repos);
        if ('error' in loaded) return { kind: 'fail', failure: { error: loaded.error } };
        spec = loaded.spec;
        allowedTools = loaded.allowedTools;
        repoMcp = loaded.mcpServers;
        agentNeeds = { label: `agent ${jobSpec.repoAgent.name}`, text: loaded.fileText };
        const repoKey = jobSpec.repoAgent.repositoryKey;
        fileAgent = {
            kind: 'repo',
            repositoryKey: repoKey,
            branch: repos.find(({ repository }) => repository.key === repoKey)?.branch ?? '',
            skills: loaded.fileSkills,
        };
        loaded.notes.forEach((note) => reporter.log(note));
        reporter.log(loaded.summary);
    }
    /** A machine agent's skills, copied into the run's plugin. */
    let machineSkills: LoadedMachineAgent['skills'] = [];
    if (jobSpec.machineAgent !== null && jobSpec.repoAgent === null) {
        const loaded = await loadMachineAgent(jobSpec, workerNameOr(hostname()));
        if ('error' in loaded) return { kind: 'fail', failure: { error: loaded.error } };
        spec = loaded.spec;
        allowedTools = loaded.allowedTools;
        machineSkills = loaded.skills;
        agentNeeds = { label: `agent ${jobSpec.machineAgent.name}`, text: loaded.fileText };
        fileAgent = {
            kind: 'machine',
            worker: workerNameOr(hostname()),
            skills: loaded.fileSkills,
        };
        loaded.notes.forEach((note) => reporter.log(note));
        reporter.log(loaded.summary);
    }
    const jobRepositories = repos.map(({ repository }) => ({
        key: repository.key,
        folder: repository.folder,
    }));
    // The MCP servers the agent file and its skills say they need, from this worker's Claude Code.
    const withNeeds = async (from: AgentJobSpec): Promise<AgentJobSpec> =>
        withNeededMcpServers(
            from,
            [
                ...(agentNeeds === null ? [] : [agentNeeds]),
                ...(await skillNeedSources(from, repos, [
                    ...machineSkills,
                    // A repository agent's own skills, from its worktree.
                    ...(fileAgent?.kind === 'repo'
                        ? fileAgent.skills.flatMap(({ folder, path }) =>
                              path === null ? [] : [{ folder, path }],
                          )
                        : []),
                ])),
            ],
            {
                repositories: jobRepositories,
                present: repoMcp.map(({ name }) => name),
                workerName: workerNameOr(hostname()),
                log: (line) => reporter.log(line),
                warn: (line) => {
                    reporter.log(`! ${line}`);
                    reporter.note('warn', line);
                },
            },
        );
    spec = await withNeeds(spec);
    // Servers from workers: this worker's own tool lists (its definitions may differ).
    spec = await withThisWorkersMcpTools(spec, jobRepositories, (line) => {
        reporter.log(line);
        reporter.note('warn', line.replace(/^! /, ''));
    });
    /** Sentences for the prompt about servers from workers that are not connected here. */
    let mcpNotes: string[] = [];
    const home: RepoWorktree | undefined = repos[0];
    const cwd = home?.cwd ?? workspace.cwd;
    const addDirs = repos.slice(1).map((repo) => repo.cwd);
    const runPath = join(home?.worktree ?? workspace.cwd, LANDED_FOLDER, `run-${job.id}`);
    const now = () => new Date().toISOString();
    let stream = newStream(context);
    /** Its max time; while it waits for a person the clock stops. */
    const clock = new MaxTimeClock(spec.limits.maxMinutes);
    /** Aborted when the job is stopped or its max time runs out. */
    const runSignal = AbortSignal.any([signal, clock.signal]);
    /** The milestones the agent reported in this job, across its runs. */
    const reached = new Set<string>();
    /**
     * A person answered after the agent was saved again in the library: the running `claude`
     * process is ended (`relaunch`) and the same session resumed with the new version, the
     * answer as its next message.
     */
    let pendingUpdate: { update: JobAgentUpdate; answer: string } | null = null;
    let relaunch = new AbortController();

    const runLibraryBlock = (
        block: Block,
        args: Readonly<Record<string, unknown>>,
        kind: string,
        onExitCode?: (code: number) => void,
    ): Promise<BlockResult> => {
        const label = block.name;
        reporter.log(`→ ${label} (${kind})`);
        const blockContext = {
            cwd,
            env: workspaceEnv(workspace),
            signal: runSignal,
            secrets: context.secrets,
            log: (line: string) => reporter.log(`  [${label}] ${line}`),
            status: (line: string) => reporter.status(`${label} · ${line}`),
            onExitCode,
            onScript: (run: ScriptRun) => reporter.record({ kind: 'script', ...run }),
        };
        switch (block.kind) {
            case 'http':
                return runHttpBlock(block, args, blockContext);
            case 'script':
                return runScriptBlock(block, args, blockContext);
            case 'mcp':
                return runMcpBlock(block, args, blockContext);
            case 'subpipeline':
                return runSubPipeline(block.id, block.name, args);
        }
    };

    /**
     * Runs a sub-pipeline the agent called as a tool: Landed starts it as a child run, this
     * worker claims and runs its jobs, and the agent waits for its output, up to its time limit.
     */
    const runSubPipeline = async (
        blockId: string,
        name: string,
        args: Readonly<Record<string, unknown>>,
    ): Promise<BlockResult> => {
        const inputs = Object.fromEntries(
            Object.entries(args).map(([key, value]) => [
                key,
                typeof value === 'string' ? value : JSON.stringify(value),
            ]),
        );
        const started = await context.retry(() =>
            context.api.startChildRun(job.id, { blockId, inputs }, signal),
        );
        reporter.log(`  [${name}] child run ${started.id}, up to ${started.timeoutSeconds} s`);
        const deadline = Date.now() + started.timeoutSeconds * 1000;
        while (!runSignal.aborted) {
            const child = await context.api.claimJob(signal, started.id).catch(() => null);
            if (child !== null) {
                await context.runChildJob(child);
                continue;
            }
            const state = await context.api.childRun(started.id, signal).catch(() => null);
            if (state !== null && state.state !== 'running') {
                reporter.log(
                    `  [${name}] ${state.state === 'finished' ? `→ ${state.label ?? state.output ?? ''}` : `✗ ${state.error ?? 'failed'}`}`,
                );
                return state.state === 'finished' && state.output !== null
                    ? { output: state.output, data: state.data ?? {} }
                    : failedResult(state.error ?? 'The sub-pipeline failed.');
            }
            if (Date.now() >= deadline) {
                await context.api.stopChildRun(started.id, signal).catch(() => null);
                return failedResult(
                    `The sub-pipeline did not finish within ${started.timeoutSeconds} s.`,
                );
            }
            await sleep(CHILD_RUN_POLL_MS, runSignal);
        }
        await context.api.stopChildRun(started.id, AbortSignal.timeout(10_000)).catch(() => null);
        return failedResult('The job was stopped.');
    };

    /** Runs a rule's block, again on Failed up to its retries; the last result and its runs. */
    const runRule = async (
        { rule, block }: JobRule,
        data: Readonly<Record<string, string>>,
    ): Promise<{ result: BlockResult; runs: number }> => {
        const args = Object.fromEntries(
            rule.inputs.map(({ name, value }) => [name, fillMilestone(value, data)]),
        );
        let runs = 0;
        for (;;) {
            runs += 1;
            const result = await runLibraryBlock(block, args, 'rule');
            if (result.output !== FAILED_OUTPUT_KEY || runs > rule.retries || signal.aborted) {
                return { result, runs };
            }
            reporter.log(`  ${block.name} failed; running it again (${runs} of ${rule.retries})`);
        }
    };

    const milestone = async (
        { milestone: reported }: JobMilestone,
        data: Readonly<Record<string, string>>,
    ): Promise<ToolAnswer> => {
        reached.add(reported.key);
        const shown = fieldsText(data);
        const rules = spec.rules.filter(({ rule }) => rule.milestone === reported.key);
        if (rules.length === 0) {
            reporter.log(`⚑ Milestone: ${reported.label}${shown ? ` · ${shown}` : ''}`);
            reporter.event({
                type: 'milestone',
                at: now(),
                key: reported.key,
                label: reported.label,
                data: { ...data },
                rule: null,
            });
            return { text: 'Noted.', isError: false };
        }
        const results: Record<string, unknown>[] = [];
        for (const jobRule of rules) {
            const { result, runs } = await runRule(jobRule, data);
            const output = jobRule.block.outputs.find(({ key }) => key === result.output);
            const outputLabel = output?.label ?? 'Failed';
            reporter.log(
                `⚑ Milestone: ${reported.label}${shown ? ` · ${shown}` : ''} → ${jobRule.block.name} → ${outputLabel}`,
            );
            reporter.event({
                type: 'milestone',
                at: now(),
                key: reported.key,
                label: reported.label,
                data: { ...data },
                rule: {
                    blockName: jobRule.block.name,
                    output: result.output,
                    outputLabel,
                    runs,
                },
            });
            results.push({
                block: jobRule.block.name,
                output: result.output,
                label: outputLabel,
                data: result.data,
                ...(output === undefined
                    ? {
                          note: `It failed${runs > 1 ? ` ${runs} times` : ''}; go on without it.`,
                      }
                    : {}),
            });
        }
        return {
            text: JSON.stringify({ milestone: reported.label, noted: true, results }, null, 2),
            isError: false,
        };
    };

    const askPerson = async (input: AskPersonInput): Promise<string> => {
        // The time it waits for the answer does not count toward its max time.
        clock.pause();
        try {
            return await askAndWait(input);
        } finally {
            clock.resume();
        }
    };

    const askAndWait = async (input: AskPersonInput): Promise<string> => {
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
                const text = `${state.answer.answeredBy} answered:\n\n${state.answer.text}`;
                const update = state.answer.agentUpdate;
                if (
                    update !== null &&
                    jobSpec.repoAgent === null &&
                    jobSpec.machineAgent === null
                ) {
                    // The answer goes to a new `claude` process with the new settings.
                    pendingUpdate = { update, answer: text };
                    relaunch.abort();
                    return `${text}\n\n(Your settings were updated: this run ends here and goes on in a moment with this answer.)`;
                }
                return text;
            }
        }
        throw new Error('The job was stopped before the person answered.');
    };

    /** What the answer fails of the checks before the hand-off, in plain words. */
    const failedChecks = async (answer: Answer): Promise<string[]> => {
        const failures: string[] = [];
        const labelOf = (key: string) =>
            spec.outputs.find((output) => output.key === key)?.label ?? key;
        for (const { check, block } of spec.checks) {
            if (check.kind === 'fields') {
                if (check.output !== answer.output) continue;
                const empty = check.fields.filter((field) => {
                    const value = answer.data[field];
                    return value === undefined || value === null || String(value).trim() === '';
                });
                if (empty.length > 0) {
                    failures.push(
                        `"${labelOf(check.output)}" needs ${empty.map((field) => `\`${field}\``).join(', ')} not empty.`,
                    );
                }
            } else if (check.kind === 'afterMilestone') {
                if (check.output !== answer.output || reached.has(check.milestone)) continue;
                const label =
                    spec.milestones.find(({ milestone: one }) => one.key === check.milestone)
                        ?.milestone.label ?? check.milestone;
                failures.push(
                    `"${labelOf(check.output)}" only after the milestone "${label}", which you have not reported.`,
                );
            } else if (block !== null && block.kind === 'script') {
                const withAnswer = block.inputs.some(({ name }) => name === CHECK_ANSWER_INPUT)
                    ? block
                    : {
                          ...block,
                          inputs: [
                              ...block.inputs,
                              { name: CHECK_ANSWER_INPUT, description: '', required: false },
                          ],
                      };
                let code: number | null = null;
                const result = await runLibraryBlock(
                    withAnswer,
                    { [CHECK_ANSWER_INPUT]: JSON.stringify(answer) },
                    'check',
                    (exitCode) => (code = exitCode),
                );
                if (code !== 0) {
                    const why =
                        typeof result.data['error'] === 'string' && code === null
                            ? `: ${result.data['error']}`
                            : code === null
                              ? '.'
                              : ` (exit code ${String(code)}).`;
                    failures.push(`${block.name} did not pass${why}`);
                }
            }
        }
        return failures;
    };

    // The memories in the job's scope: listed in the prompt, the pinned ones in full. Without
    // them (an older API, a network error) the agent runs without its memory tools.
    const memoryContext = await loadMemory(context, job);
    const memoryHandlers: MemoryHandlers | null =
        memoryContext === null
            ? null
            : {
                  canSave: memoryContext.canSave,
                  needsApproval: memoryContext.needsApproval,
                  read: async (name) => {
                      reporter.log(`Memory: opens ${name}`);
                      return context.api.memoryLookup(job.id, 'read', name, signal);
                  },
                  search: async (query) => {
                      reporter.log(`Memory: searches "${query}"`);
                      return context.api.memoryLookup(job.id, 'search', query, signal);
                  },
                  save: async (input) => {
                      const answer = await context.api.saveMemory(job.id, input, signal);
                      reporter.log(
                          answer.isError
                              ? `Memory: could not save ${input.name}: ${answer.text}`
                              : `Memory: saved ${input.name}${memoryContext.needsApproval ? ' (draft)' : ''}`,
                      );
                      return answer;
                  },
              };
    /**
     * `create_sub_tickets`: what the ticket's worktrees hold is committed first on its branch
     * ("Landed: checkpoint before sub-tickets"), so the sub-tickets' branches start from it.
     */
    const createSubTickets = async (input: CreateSubTicketsInput): Promise<ToolAnswer> => {
        reporter.log(
            `⑂ Splits the ticket into ${input.tickets.length} sub-ticket${input.tickets.length === 1 ? '' : 's'}: ${input.tickets.map(({ title }) => title).join(' · ')}`,
        );
        for (const repo of repos) {
            if (await commitPending(repo.worktree, CHECKPOINT_COMMIT_MESSAGE)) {
                const line = `${repo.repository.key}: committed the work so far on ${repo.branch} — "${CHECKPOINT_COMMIT_MESSAGE}"`;
                reporter.log(line);
                reporter.note('info', line);
            }
        }
        const answer = await context.retry(() =>
            context.api.createSubTickets(job.id, input, signal),
        );
        if (answer.error !== null) {
            reporter.log(`✗ No sub-tickets: ${answer.error}`);
            reporter.note('warn', `No sub-tickets: ${answer.error}`);
            return { text: answer.error, isError: true };
        }
        reporter.note(
            'info',
            `Made ${answer.tickets.length} sub-ticket${answer.tickets.length === 1 ? '' : 's'}, running in parallel: ${answer.tickets.map(({ key, title }) => `${key} ${title}`).join(' · ')}`,
        );
        for (const made of answer.tickets) {
            reporter.log(
                `  ${made.key} ${made.title} · ${made.agentName ?? made.pipelineName ?? ''} · ${made.branch}${made.budgetUsd === null ? '' : ` · max $${made.budgetUsd.toFixed(2)}`}`,
            );
        }
        await reporter.flush();
        return {
            text: JSON.stringify(
                {
                    created: answer.tickets.map(({ key, title, branch }) => ({
                        key,
                        title,
                        branch,
                    })),
                    note: 'They run now, in parallel. Finish your step; a later step waits for them and merges their branches into this ticket.',
                },
                null,
                2,
            ),
            isError: false,
        };
    };
    /**
     * `update_ticket`: the API changes the ticket and notes the change on this step's run (the
     * timeline); the run log gets the same event, so the Run tab shows it where it happened.
     */
    const updateTicket = async (input: UpdateTicketToolInput): Promise<ToolAnswer> => {
        const answer = await context.retry(() => context.api.updateTicket(job.id, input, signal));
        if (answer.error !== null) {
            reporter.log(`✗ Ticket not updated: ${answer.error}`);
            reporter.note('warn', `Ticket not updated: ${answer.error}`);
            return { text: answer.error, isError: true };
        }
        if (answer.changes.length === 0) {
            reporter.log('Ticket update: nothing changed');
            return { text: 'Nothing changed: the ticket already says that.', isError: false };
        }
        reporter.log(`✎ Updated the ticket: ${answer.changes.join('; ')}`);
        reporter.record({
            kind: 'event',
            at: new Date().toISOString(),
            event: {
                type: 'ticketUpdated',
                at: new Date().toISOString(),
                agentName: spec.agent.name,
                blockTitle: job.node.title,
                changes: answer.changes,
            },
        });
        return { text: `Updated the ticket: ${answer.changes.join('; ')}.`, isError: false };
    };
    const testAccess = spec.tests?.access ?? 'none';
    const testTools =
        testAccess === 'none'
            ? null
            : new WorkerTestTools({
                  api: context.api,
                  jobId: job.id,
                  access: testAccess,
                  signal,
                  cwd,
                  log: (line) => reporter.log(line),
                  onMachineWrite: () => MachineTestsSync.nudge(),
              });
    const memoryToolNames = [
        ...(memoryContext === null
            ? []
            : [
                  READ_MEMORY_TOOL,
                  SEARCH_MEMORY_TOOL,
                  ...(memoryContext.canSave ? [SAVE_MEMORY_TOOL] : []),
              ]),
        ...(spec.split === null ? [] : [CREATE_SUB_TICKETS_TOOL]),
        ...(spec.updateTicket ? [UPDATE_TICKET_TOOL] : []),
        // The test tools its block's tests permission gives (none, read, run, write).
        ...testToolNamesOf(testAccess),
    ];
    // A repository agent's own allowed tools, with the memory tools.
    const runAllowedTools =
        allowedTools === undefined
            ? undefined
            : [...allowedTools, ...memoryToolNames.filter((name) => !allowedTools?.includes(name))];

    // MCP tools are served by their own servers, which `claude` starts from tools.json.
    const servedTools: JobTool[] = spec.tools.filter(({ block }) => block.kind !== 'mcp');
    const endpoint = new ToolsEndpoint(servedTools, spec.milestones, {
        runBlock: (tool, args) => runLibraryBlock(tool.block, args, 'block tool'),
        askPerson,
        milestone,
        memory: memoryHandlers,
        subTickets:
            spec.split === null
                ? null
                : { remaining: spec.split.remaining, create: createSubTickets },
        updateTicket: spec.updateTicket ? updateTicket : null,
        tests: testTools,
    });
    // A test environment's worker secrets, by name, for signing in; never logged.
    const testEnv = await testSecretsEnv(context, job.id, spec.tests, signal, (line) =>
        reporter.log(line),
    );
    try {
        const tools = await endpoint.start();
        reporter.status('Packing the agent');
        /** Writes the run folder for the agent as `spec` has it; an error when it cannot run. */
        const pack = async (): Promise<RunFolder | { error: string }> => {
            mcpNotes = [];
            const servers = await runMcpServersOf(
                spec,
                context.secrets,
                (line) => reporter.log(line),
                {
                    repositories: jobRepositories,
                    repoMcp,
                    unavailable: ({ line, sentence }) => {
                        reporter.log(`! ${line}`);
                        reporter.note('warn', line);
                        mcpNotes.push(sentence);
                    },
                },
            );
            if ('error' in servers) return servers;
            const fromWorkers = workerSourcesOf(spec);
            if (spec.mcpServers.length + fromWorkers.length > 0) {
                reporter.event({
                    type: 'mcpServers',
                    at: new Date().toISOString(),
                    servers: [
                        ...spec.mcpServers.map((one) => ({ ...one, worker: false })),
                        ...fromWorkers.map((one) => ({ ...one, worker: true })),
                    ]
                        .slice(0, 20)
                        .map(({ server, filter, knownTools, worker }) => ({
                            name: server.name,
                            mode: filter.mode,
                            toolCount: mcpFilterSummary(filter, knownTools).count,
                            tools: filter.tools.slice(0, 300),
                            worker,
                        })),
                });
            }
            const written = await writeRunFolder(
                runPath,
                job.id,
                spec,
                tools,
                servers,
                (sha256) => context.api.skillBlob(sha256, signal),
                runAllowedTools,
                memoryToolNames,
                runMcpAccessOf(spec).agentTools,
            );
            await addRepoSkills(context, spec, repos, join(written.pluginDir, 'skills'), fileAgent);
            await copyMachineSkills(
                machineSkills,
                join(written.pluginDir, 'skills'),
                new Set(spec.skills.map((skill) => skill.folderName)),
                (line) => reporter.log(line),
            );
            await logInstructions(context, spec, repos);
            return written;
        };
        const packed = await pack();
        if ('error' in packed) return { kind: 'fail', failure: { error: packed.error } };
        let folder = packed;
        const jsonSchema = JSON.stringify(jobOutputJsonSchema(spec.outputs));

        let costUsd: number | null = null;
        let turns: number | null = null;
        /** One `claude` run of the job: a new session, or `resumeSessionId` resumed. */
        const runClaude = async (prompt: string, resumeSessionId: string | null) => {
            context.usage.startRun(resumeSessionId !== null);
            stream = newStream(context);
            relaunch = new AbortController();
            // After an update, what is left of the new version's spend limit.
            const maxSpendUsd =
                spec.limits.maxSpendUsd === null || costUsd === null
                    ? spec.limits.maxSpendUsd
                    : Math.max(0.01, Math.round((spec.limits.maxSpendUsd - costUsd) * 100) / 100);
            const mcpAccess = runMcpAccessOf(spec);
            const args = await withToolListsInFile(
                claudeCommandArgs(
                    { ...spec.agent, ...spec.limits, maxSpendUsd },
                    // The prompt goes on stdin, whatever its length.
                    null,
                    [...agentToolNamesOf(spec, memoryToolNames), ...mcpAccess.allowed],
                    {
                        pluginDir: folder.pluginDir,
                        mcpConfig: folder.mcpConfig,
                        jsonSchema,
                        // The test tools its permission does not give are refused outright.
                        disallowedTools: [...mcpAccess.denied, ...deniedTestToolNames(testAccess)],
                        resumeSessionId,
                        addDirs,
                        // A repository or machine agent's own list, with its MCP servers' tools.
                        ...(runAllowedTools === undefined
                            ? {}
                            : {
                                  allowedTools: [
                                      ...new Set([...runAllowedTools, ...mcpAccess.allowed]),
                                  ],
                              }),
                    },
                ),
                folder.path,
            );
            reporter.log(shownCommand(args, prompt));
            reporter.record({
                kind: 'start',
                at: now(),
                agentName: spec.agent.name,
                model: spec.agent.model,
                session: resumeSessionId === null ? 'new' : 'resumed',
                sessionId: resumeSessionId,
            });
            reporter.status(
                resumeSessionId ? `Resuming ${spec.agent.name}` : `Starting ${spec.agent.name}`,
            );
            const stderr: string[] = [];
            const exit = await runChild('claude', args, {
                cwd,
                env: childEnv({
                    ...workspaceEnv(workspace),
                    ...testEnv,
                    // The other repositories' CLAUDE.md load as the working directory's does.
                    ...(addDirs.length > 0
                        ? { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' }
                        : {}),
                    // An "Ask a person" call waits for as long as the person takes.
                    CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '0',
                    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0',
                }),
                signal: AbortSignal.any([runSignal, relaunch.signal]),
                stdin: prompt,
                onStdoutLine: (line) => stream.line(line),
                onStderrLine: (line) => {
                    stderr.push(line);
                    if (stderr.length > 40) stderr.shift();
                    reporter.log(line);
                },
            });
            return { exit, stderr, result: stream.result, otherLines: stream.otherLines };
        };

        const spent = () => ({ costUsd, turns });
        let sessionId: string | null = spec.resumeSessionId;
        let resuming = sessionId !== null;
        const where = { repos, cwd };
        let prompt = resuming
            ? resumePrompt(job, spec, where, memoryContext)
            : withMcpNotes(agentPrompt(job, spec, where, memoryContext), mcpNotes);
        const recordPrompt = (given: string) =>
            reporter.recordContext({
                inputs: job.inputs,
                secrets: job.needs.secrets,
                prompt: given,
                agentName: spec.agent.name,
                model: spec.agent.model,
            });
        recordPrompt(prompt);
        let failedTries = 0;
        clock.start();
        if (clock.maxMinutes !== null) {
            reporter.log(`Max time: ${clock.maxMinutes} min, not counting waits for a person`);
        }

        for (;;) {
            const run = await runClaude(prompt, sessionId);
            const updated = pendingUpdate as { update: JobAgentUpdate; answer: string } | null;
            if (updated !== null && !signal.aborted && !clock.expired) {
                // A person answered after the agent was updated: the same session goes on with
                // the new version's settings, the answer as its next message.
                pendingUpdate = null;
                if (run.result !== null) {
                    costUsd = (costUsd ?? 0) + (run.result.costUsd ?? 0);
                    turns = (turns ?? 0) + (run.result.turns ?? 0);
                }
                const { update, answer } = updated;
                spec = await withThisWorkersMcpTools(
                    await withNeeds(update.spec),
                    jobRepositories,
                    (line) => reporter.log(line),
                );
                clock.setLimit(spec.limits.maxMinutes);
                endpoint.replace(
                    spec.tools.filter(({ block }) => block.kind !== 'mcp'),
                    spec.milestones,
                );
                await rm(runPath, { recursive: true, force: true });
                const repacked = await pack();
                if ('error' in repacked) {
                    return { kind: 'fail', failure: { error: repacked.error, ...spent() } };
                }
                folder = repacked;
                const line = `Agent updated v${update.fromVersion} → v${update.toVersion} while waiting — resumed with the new settings`;
                reporter.log(
                    `↻ ${line}${update.changes.length > 0 ? ` (${update.changes.join('; ')})` : ''}`,
                );
                reporter.note('info', line);
                sessionId = stream.sessionId ?? sessionId;
                resuming = sessionId !== null;
                prompt =
                    sessionId === null
                        ? withMcpNotes(agentPrompt(job, spec, where, memoryContext), mcpNotes)
                        : `Your settings were updated${update.changes.length > 0 ? `: ${update.changes.join('; ')}` : ''}.\n\n${answer}`;
                recordPrompt(prompt);
                continue;
            }
            if (clock.expired) {
                const result = run.result;
                if (result !== null) {
                    costUsd = (costUsd ?? 0) + (result.costUsd ?? 0);
                    turns = (turns ?? 0) + (result.turns ?? 0);
                }
                reporter.log(`✗ ${clock.message}`);
                return {
                    kind: 'fail',
                    failure: {
                        error: clock.message,
                        sessionId: result?.sessionId ?? stream.sessionId ?? sessionId,
                        ...spent(),
                    },
                };
            }
            if (run.exit.startError !== null) {
                return {
                    kind: 'fail',
                    failure: {
                        error:
                            run.exit.startError.code === 'ENOENT'
                                ? 'claude not found on PATH — install Claude Code on this worker.'
                                : `Could not start claude: ${run.exit.startError.message}`,
                        ...spent(),
                    },
                };
            }
            if (run.exit.stopped) {
                return { kind: 'fail', failure: { error: 'The job was stopped.', ...spent() } };
            }
            const result = run.result;
            if (result !== null) {
                costUsd = (costUsd ?? 0) + (result.costUsd ?? 0);
                turns = (turns ?? 0) + (result.turns ?? 0);
            }
            if (resuming) {
                resuming = false;
                if (resumeFailed(result)) {
                    // The safeguard: a session that cannot be resumed starts again, with notes.
                    const why = [...run.stderr, ...(result?.errors ?? [])].slice(-2).join(' · ');
                    const message = `Could not continue the session of the last run${why ? ` (${why})` : ''}; starting a new run with its notes.`;
                    reporter.log(`↺ ${message}`);
                    reporter.event({ type: 'resumeFallback', at: now(), message });
                    sessionId = null;
                    prompt = withMcpNotes(agentPrompt(job, spec, where, memoryContext), mcpNotes);
                    recordPrompt(prompt);
                    continue;
                }
                reporter.event({ type: 'resumed', at: now() });
            }
            if (result === null) {
                const tail = [...run.stderr, ...run.otherLines].slice(-5).join(' · ');
                return {
                    kind: 'fail',
                    failure: {
                        error: `claude exited with ${run.exit.code === null ? `signal ${run.exit.signal ?? '?'}` : `code ${run.exit.code}`} before it finished${tail ? `: ${tail}` : '.'}`,
                        sessionId,
                        ...spent(),
                    },
                };
            }
            sessionId = result.sessionId ?? sessionId;
            const given = checkAnswer(spec, result.structuredOutput);
            // A Run tests step's output is what its results say, not what the agent picked.
            const picked: typeof given =
                spec.tests?.run && testTools !== null
                    ? {
                          ...testTools.verdict(),
                          notes: 'error' in given ? null : given.notes,
                      }
                    : given;
            if (picked !== given && !('error' in picked)) {
                reporter.log(`Tests verdict: ${picked.output} (${picked.data['summary'] ?? ''})`);
            }
            reporter.record({
                kind: 'result',
                at: now(),
                ok: !result.isError && result.subtype === 'success' && !('error' in picked),
                output: 'error' in picked ? null : picked.output,
                costUsd: result.costUsd,
                turns: result.turns,
                message:
                    result.isError || result.subtype !== 'success'
                        ? failureOf(spec, result)
                        : 'error' in picked
                          ? picked.error
                          : null,
            });
            reporter.log(
                `Run over: ${result.subtype}, ${result.turns ?? '?'} turns, $${(result.costUsd ?? 0).toFixed(2)}`,
            );
            if (result.isError || result.subtype !== 'success') {
                return {
                    kind: 'fail',
                    failure: { error: failureOf(spec, result), sessionId, ...spent() },
                };
            }
            const answer = picked;
            const failures = 'error' in answer ? [answer.error] : await failedChecks(answer);
            if (failures.length === 0 && !('error' in answer)) {
                const label =
                    spec.outputs.find(({ key }) => key === answer.output)?.label ?? answer.output;
                reporter.log(`Output: ${label}`);
                return {
                    kind: 'finish',
                    finish: {
                        output: answer.output,
                        data: answer.data,
                        notes: answer.notes,
                        sessionId,
                        ...spent(),
                    },
                };
            }
            failedTries += 1;
            const retry = failedTries <= spec.checkTries && sessionId !== null && !signal.aborted;
            const message = failures.join(' ');
            reporter.log(`✗ Check failed (try ${failedTries}): ${message}`);
            reporter.event({
                type: 'checkFailed',
                at: now(),
                message,
                tryNumber: failedTries,
                retried: retry,
            });
            if (!retry) {
                return {
                    kind: 'fail',
                    failure: {
                        error: `Invalid output: ${message}`,
                        invalidOutput: true,
                        sessionId,
                        ...spent(),
                    },
                };
            }
            reporter.status(`Sending the failed check back to ${spec.agent.name}`);
            prompt = checkRetryPrompt(failures, spec.checkTries - failedTries);
        }
    } finally {
        clock.stop();
        await endpoint.close();
        await rm(runPath, { recursive: true, force: true });
    }
}

/**
 * The memories the job starts with, logged; null when the API could not give them (the agent
 * then works without memory).
 */
export async function loadMemory(
    context: JobContext,
    job: WorkerJob,
): Promise<JobMemoryContext | null> {
    try {
        const memory = await context.retry(() => context.api.memoryContext(job.id, context.signal));
        const pinned = memory.pinned.map(({ name }) => name);
        context.reporter.log(
            `Memory: ${memory.index.length} in scope${pinned.length > 0 ? `; given in full: ${pinned.join(', ')}` : ''}${memory.canSave ? `; may save (${memory.needsApproval ? 'drafts' : 'directly'})` : ''}`,
        );
        return memory;
    } catch (error) {
        context.reporter.log(
            `Memory: could not be read (${error instanceof Error ? error.message : String(error)}); the agent works without it`,
        );
        return null;
    }
}

/** A reader of one `claude` run's output, logging to the job. */
function newStream(context: JobContext): ClaudeStream {
    return new ClaudeStream({
        log: (line) => context.reporter.log(line),
        status: (line) => context.reporter.status(line),
        message: (message) => {
            context.usage.message(message);
            const sessionId = message['session_id'];
            // Landed keeps it, so a person's restart can resume a run it stopped.
            if (typeof sessionId === 'string' && sessionId !== '') {
                context.reporter.session(sessionId);
            }
        },
        entry: (entry) => context.reporter.record(entry),
    });
}
