import { lstat, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
    MachineAgentRef,
    parseAgentFile,
    REPO_AGENT_READ_ONLY_TOOLS,
    SKILL_FILE_NAME,
    type AgentJobSpec,
} from '@landed/contracts';
import { copySkillFolder } from '../skill-folders';
import { mapAgentFile, type LoadedRepoAgent } from './repo-agent';

// A machine's agent as a pipeline step: `~/.claude/agents/<name>.md` on the worker that runs
// the step (`$CLAUDE_CONFIG_DIR/agents` when that variable is set; on Windows `~` is the
// user's profile folder). It is mapped onto the run as a repository agent's file is
// (contracts `library/repo-agent.ts`: body, model, the safe tools it lists); the skills its
// `skills:` names are copied from `~/.claude/skills/<folder>` into the run's plugin. A worker
// without the file fails the job with a message that names the agent and the worker.

/** The longest agent file read: an agent's instructions are far shorter. */
const MAX_AGENT_FILE_BYTES = 256 * 1024;

/** Claude Code's own folder on this machine: `$CLAUDE_CONFIG_DIR`, else `~/.claude`. */
export function claudeConfigDir(): string {
    const dir = process.env['CLAUDE_CONFIG_DIR']?.trim();
    return dir !== undefined && dir !== '' ? dir : join(homedir(), '.claude');
}

/** A machine agent ready to run, and the machine's skill folders its file names. */
export interface LoadedMachineAgent extends LoadedRepoAgent {
    /** Skill folders to copy into the run's plugin, by folder name and path. */
    readonly skills: readonly { readonly folder: string; readonly path: string }[];
}

/** Whether `path` is a plain folder (not a link) with a SKILL.md file. */
async function isSkillFolder(path: string): Promise<boolean> {
    const [folder, file] = await Promise.all([
        lstat(path).catch(() => null),
        lstat(join(path, SKILL_FILE_NAME)).catch(() => null),
    ]);
    return folder !== null && folder.isDirectory() && file !== null && file.isFile();
}

/**
 * Reads the step's machine agent from this machine and fills the job's agent from it; a file
 * that is not there (or a link, or not a plain file) is an error that names the agent, the path
 * and this worker.
 */
export async function loadMachineAgent(
    spec: AgentJobSpec,
    workerName: string,
): Promise<LoadedMachineAgent | { readonly error: string }> {
    const ref = spec.machineAgent;
    if (ref === null) return { error: 'This step runs no machine agent.' };
    if (!MachineAgentRef.safeParse(ref).success) {
        return { error: `"${ref.name}" is not an agent file name.` };
    }
    const config = claudeConfigDir();
    const path = join(config, 'agents', `${ref.name}.md`);
    const shown = `~/.claude/agents/${ref.name}.md`;
    const notThere = {
        error: `The machine agent ${ref.name} is not on worker ${workerName}: ${shown} is not there. Run the step on a worker that has it (the Agents page lists machine agents per worker), or copy the agent into Landed.`,
    };
    // Links are never followed: only a plain file in the agents folder is read.
    const info = await lstat(path).catch(() => null);
    if (info === null || !info.isFile()) return notThere;
    if (info.size > MAX_AGENT_FILE_BYTES) {
        return {
            error: `${shown} on ${workerName} is larger than ${MAX_AGENT_FILE_BYTES / 1024} KB.`,
        };
    }
    const fileText = await readFile(path, 'utf8');
    const file = parseAgentFile(fileText);
    const { agent, model, tools, name } = mapAgentFile(spec, file, ref.name);
    const skills: { folder: string; path: string }[] = [];
    const missing: string[] = [];
    for (const folder of file.skills) {
        const from = join(config, 'skills', folder);
        if (/[\\/]|^\.\.?$/.test(folder) || !(await isSkillFolder(from))) missing.push(folder);
        else skills.push({ folder, path: from });
    }
    const builtIn = tools.allowed.filter((tool) => !tool.startsWith('mcp__') && tool !== 'Skill');
    const summary = [
        `Machine agent: ${name} (${shown} on ${workerName})`,
        `model ${agent.model}${model === null ? ` (the file says ${file.model ?? 'none'}: default)` : ''}`,
        `tools ${builtIn.join(', ') || 'none'}`,
        ...(skills.length > 0 ? [`skills ${skills.map(({ folder }) => folder).join(', ')}`] : []),
        ...(tools.leftOut.length > 0 ? [`left out: ${tools.leftOut.join(', ')}`] : []),
    ].join(' · ');
    const notes: string[] = [
        ...(file.tools === null
            ? [`No tools listed in ${shown}: read only (${REPO_AGENT_READ_ONLY_TOOLS.join(', ')})`]
            : []),
        ...missing.map(
            (folder) =>
                `Skill ${folder} of ${shown} not found in ~/.claude/skills on ${workerName}`,
        ),
    ];
    return {
        spec: { ...spec, agent },
        allowedTools: tools.allowed,
        summary,
        notes,
        mcpServers: [],
        fileText,
        skills,
    };
}

/** Copies a machine agent's skills into the run's plugin, beside its Landed skills. */
export async function copyMachineSkills(
    skills: LoadedMachineAgent['skills'],
    skillsDir: string,
    taken: ReadonlySet<string>,
    log: (line: string) => void,
): Promise<void> {
    for (const { folder, path } of skills) {
        if (taken.has(folder)) {
            log(`Skill ${folder} of the machine left out: a Landed skill has the same folder name`);
            continue;
        }
        await copySkillFolder(path, join(skillsDir, folder));
    }
}
