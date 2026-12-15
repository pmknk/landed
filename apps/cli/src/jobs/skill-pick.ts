import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    budgetOf,
    RUN_PLUGIN_NAME,
    SKILL_PICK_BUDGET_USD,
    SKILL_PICK_MAX_TURNS,
    SKILL_PICK_MODEL,
    type SkillPick,
    type SkillSettings,
    type WorkerJob,
} from '@landed/contracts';
import { childEnv, runChild } from '../shared/child-process';
import { ClaudeStream } from './agent/claude-stream';
import { writeSkill, type SkillBlobSource } from './skill-folders';
import type { JobContext, JobOutcome } from './job-context';

// "Will an agent pick it?": each example task runs once with `claude -p` on a small model,
// with a tiny budget and one or two turns, the skill installed as a plugin and only the Skill
// tool allowed. A task picked the skill when the agent called the Skill tool with it.

/** The Skill tool, as `claude` names it in its stream. */
const SKILL_TOOL = 'Skill';

/** Whether a Skill tool call is for this skill: by its folder name, or `<plugin>:<folder>`. */
export function callsSkill(input: unknown, folderName: string): boolean {
    if (typeof input !== 'object' || input === null) return false;
    const record = input as Record<string, unknown>;
    const named = record['skill'] ?? record['command'] ?? record['name'];
    if (typeof named !== 'string') return false;
    const bare = named.replace(/^\//, '');
    return bare === folderName || bare.endsWith(`:${folderName}`);
}

/** The arguments of one pick test (its task goes on stdin): the plugin, Skill only, small limits. */
export function skillPickArgs(pluginDir: string): string[] {
    return [
        '-p',
        '--plugin-dir',
        pluginDir,
        '--model',
        SKILL_PICK_MODEL,
        '--permission-mode',
        'dontAsk',
        '--strict-mcp-config',
        '--tools',
        SKILL_TOOL,
        '--allowedTools',
        SKILL_TOOL,
        '--max-turns',
        String(SKILL_PICK_MAX_TURNS),
        '--max-budget-usd',
        budgetOf(SKILL_PICK_BUDGET_USD),
        '--output-format',
        'stream-json',
        '--verbose',
    ];
}

/** Writes a plugin with only the skill. */
async function writeSkillPlugin(
    folder: string,
    skill: SkillSettings,
    blobs: SkillBlobSource,
): Promise<string> {
    const pluginDir = join(folder, 'plugin');
    await mkdir(join(pluginDir, '.claude-plugin'), { recursive: true, mode: 0o700 });
    await writeFile(
        join(pluginDir, '.claude-plugin', 'plugin.json'),
        `${JSON.stringify({ name: RUN_PLUGIN_NAME, version: '1.0.0', description: 'A skill under test.' }, null, 4)}\n`,
    );
    await writeSkill(join(pluginDir, 'skills'), skill, 'run', blobs);
    return pluginDir;
}

export async function runSkillPick(context: JobContext, job: WorkerJob): Promise<JobOutcome> {
    const test = job.testRun;
    const skill = test?.skill ?? null;
    if (test === null || skill === null) throw new Error('The job has no skill to test.');
    const { reporter, signal } = context;
    const folder = await mkdtemp(join(tmpdir(), 'landed-skill-'));
    const picks: SkillPick[] = [];
    let costUsd = 0;
    try {
        const pluginDir = await writeSkillPlugin(folder, skill, (sha256) =>
            context.api.skillBlob(sha256, signal),
        );
        for (const [index, task] of test.tasks.entries()) {
            if (signal.aborted) break;
            reporter.status(`Task ${index + 1} of ${test.tasks.length}`);
            reporter.log(`▶ Task ${index + 1}: ${task}`);
            let picked = false;
            context.usage.startRun(false);
            const stream = new ClaudeStream({
                log: (line) => reporter.log(`  ${line}`),
                status: () => undefined,
                toolUse: (name, input) => {
                    if (name === SKILL_TOOL && callsSkill(input, skill.folderName)) picked = true;
                },
                message: (message) => context.usage.message(message),
            });
            const exit = await runChild('claude', skillPickArgs(pluginDir), {
                cwd: context.workspace.cwd,
                env: childEnv(),
                signal,
                stdin: task,
                onStdoutLine: (line) => stream.line(line),
                onStderrLine: (line) => reporter.log(`  ${line}`),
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
            const cost = stream.result?.costUsd ?? null;
            costUsd += cost ?? 0;
            reporter.log(`  ${picked ? '✓ Picked the skill' : '✗ Did not pick the skill'}`);
            picks.push({ task, picked, costUsd: cost });
        }
    } finally {
        await rm(folder, { recursive: true, force: true });
    }
    if (signal.aborted) return { kind: 'fail', failure: { error: 'The job was stopped.' } };
    const count = picks.filter(({ picked }) => picked).length;
    reporter.log(`Picked for ${count} of ${picks.length} tasks`);
    return {
        kind: 'finish',
        finish: {
            output: 'done',
            data: { picks },
            costUsd: Math.round(costUsd * 10_000) / 10_000,
        },
    };
}
