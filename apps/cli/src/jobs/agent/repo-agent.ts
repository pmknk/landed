import { lstat, readFile, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import {
    FilesAccess,
    MAX_AGENT_NAME_LENGTH,
    parseAgentFile,
    repoAgentAllowedTools,
    repoAgentModelOf,
    repoPathOf,
    REPO_AGENT_READ_ONLY_TOOLS,
    REPO_SKILLS_DIR,
    SKILL_FILE_NAME,
    type AgentJobSpec,
    type RepoAgentFile,
} from '@landed/contracts';
import { readMcpJson, type ClaudeMcpServer } from '../../mcp/claude-mcp-config';
import type { RepoWorktree } from '../workspace';
import { agentToolNamesOf } from './run-folder';

// A repository agent as a pipeline step: its file is read from the ticket's worktree of its
// repository (the ticket's branch, not main), and the job's stand-in agent is filled from it.
// How the file maps onto the run (model, body, tools) is in contracts `library/repo-agent.ts`.

/** The longest agent file read: an agent's instructions are far shorter. */
const MAX_AGENT_FILE_BYTES = 256 * 1024;

/** A repository agent ready to run: the job's spec with its agent, and its allowed tools. */
export interface LoadedRepoAgent {
    readonly spec: AgentJobSpec;
    readonly allowedTools: readonly string[];
    /** What the log says it ran. */
    readonly summary: string;
    /** Lines the log shows before it: what the file left to Landed's defaults. */
    readonly notes: readonly string[];
    /**
     * The servers of its repository's `.mcp.json` (the ticket's branch) when an Owner or an
     * Admin turned on "Use the repository's .mcp.json"; else none.
     */
    readonly mcpServers: readonly ClaudeMcpServer[];
    /** The agent file's text (its frontmatter may name MCP servers it needs). */
    readonly fileText: string;
    /**
     * The skills its file names (`skills:`), each with the folder it is read from, or null when
     * it is not there: a repository agent's in its repository's worktree (`.claude/skills`, which
     * Claude Code loads itself), a machine agent's in `~/.claude/skills` (copied into the run).
     */
    readonly fileSkills: readonly { readonly folder: string; readonly path: string | null }[];
}

/** Whether `path` is a plain folder (not a link) with a SKILL.md file. */
export async function isSkillFolder(path: string): Promise<boolean> {
    const [folder, file] = await Promise.all([
        lstat(path).catch(() => null),
        lstat(join(path, SKILL_FILE_NAME)).catch(() => null),
    ]);
    return folder !== null && folder.isDirectory() && file !== null && file.isFile();
}

/** A skill folder name from an agent file that is safe to look up (no path, no `..`). */
export const isPlainSkillFolder = (folder: string): boolean =>
    folder !== '' && !/[\\/]|^\.\.?$/.test(folder);

/** A parsed agent file as the job's agent (Landed's defaults for what it leaves out). */
export function mapAgentFile(spec: AgentJobSpec, file: RepoAgentFile, fileName: string) {
    const model = repoAgentModelOf(file.model);
    const tools = repoAgentAllowedTools(file.tools, agentToolNamesOf(spec));
    const edits = tools.allowed.some((tool) => /^(Edit|Write)\b/.test(tool));
    const name = (file.name ?? fileName).slice(0, MAX_AGENT_NAME_LENGTH);
    const agent = {
        ...spec.agent,
        name,
        description: file.description ?? '',
        model: model ?? spec.agent.model,
        instructions: file.body,
        filesAccess: edits ? FilesAccess.enum.edit : FilesAccess.enum.read,
        commands: [],
        subAgents: false,
    };
    return { agent, model, tools, name };
}

/** Whether `path` is `root` or inside it. */
const inside = (root: string, path: string): boolean =>
    path === root || path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);

/**
 * Reads the step's repository agent from the ticket's worktree and fills the job's agent from
 * it; a file the ticket's branch does not have (or one that is not a plain file inside the
 * worktree) is an error that names the file and the branch.
 */
export async function loadRepoAgent(
    spec: AgentJobSpec,
    repos: readonly RepoWorktree[],
): Promise<LoadedRepoAgent | { readonly error: string }> {
    const ref = spec.repoAgent;
    if (ref === null) return { error: 'This step runs no repository agent.' };
    const shown = `${ref.repositoryKey}/${repoPathOf({ kind: 'agent', name: ref.name })}`;
    const repo = repos.find((one) => one.repository.key === ref.repositoryKey);
    if (repo === undefined) {
        return { error: `${shown}: the step has no worktree of ${ref.repositoryKey}.` };
    }
    const path = join(repo.cwd, repoPathOf({ kind: 'agent', name: ref.name }));
    const notThere = { error: `${shown} is not in branch ${repo.branch}.` };
    const info = await lstat(path).catch(() => null);
    if (info === null) return notThere;
    // A link may point anywhere: only a file that really is inside the worktree is read.
    const [real, root] = await Promise.all([
        realpath(path).catch(() => null),
        realpath(repo.worktree).catch(() => null),
    ]);
    if (real === null || root === null || !inside(root, real)) return notThere;
    const target = info.isSymbolicLink() ? await lstat(real).catch(() => null) : info;
    if (target === null || !target.isFile()) return notThere;
    if (target.size > MAX_AGENT_FILE_BYTES) {
        return { error: `${shown} is larger than ${MAX_AGENT_FILE_BYTES / 1024} KB.` };
    }
    const fileText = await readFile(real, 'utf8');
    const file = parseAgentFile(fileText);
    const { agent, model, tools, name } = mapAgentFile(spec, file, ref.name);
    // The repository's `.mcp.json` servers, only when its settings allow them: a file without
    // `tools` may use every one of them, else the `mcp__<server>…` tools it lists.
    let mcpServers: ClaudeMcpServer[] = [];
    const mcpTools: string[] = [];
    let mcpNote: string | null = null;
    if (repo.repository.useMcpJson) {
        mcpServers = await readMcpJson(repo.cwd);
        if (mcpServers.length === 0 && repo.cwd !== repo.worktree) {
            mcpServers = await readMcpJson(repo.worktree);
        }
        for (const server of mcpServers) {
            const prefix = `mcp__${server.name}`;
            if (file.tools === null) mcpTools.push(prefix);
            else {
                mcpTools.push(
                    ...file.tools.filter(
                        (tool) => tool === prefix || tool.startsWith(`${prefix}__`),
                    ),
                );
            }
        }
        mcpNote =
            mcpServers.length === 0
                ? `${ref.repositoryKey} allows its .mcp.json, but branch ${repo.branch} has none`
                : `MCP servers from ${ref.repositoryKey}/.mcp.json: ${mcpServers.map(({ name }) => name).join(', ')} (tools ${mcpTools.join(', ') || 'none'})`;
    }
    const leftOut = tools.leftOut.filter(
        (tool) => !mcpTools.some((one) => tool === one || tool.startsWith(`${one}__`)),
    );
    const builtIn = tools.allowed.filter((tool) => !tool.startsWith('mcp__') && tool !== 'Skill');
    const summary = [
        `Repository agent: ${name} (${shown} @ ${repo.branch})`,
        `model ${agent.model}${model === null ? ` (the file says ${file.model ?? 'none'}: default)` : ''}`,
        `tools ${builtIn.join(', ') || 'none'}`,
        ...(leftOut.length > 0 ? [`left out: ${leftOut.join(', ')}`] : []),
    ].join(' · ');
    // A file without `tools` runs read only (Claude Code would give it every tool).
    const notes: string[] = [
        ...(file.tools === null
            ? [`No tools listed in ${shown}: read only (${REPO_AGENT_READ_ONLY_TOOLS.join(', ')})`]
            : []),
        ...(mcpNote === null ? [] : [mcpNote]),
    ];
    return {
        spec: { ...spec, agent },
        allowedTools: [...tools.allowed, ...mcpTools],
        summary,
        notes,
        mcpServers,
        fileText,
        fileSkills: await Promise.all(
            file.skills.map(async (folder) => {
                const path = join(repo.cwd, REPO_SKILLS_DIR, folder);
                const found = isPlainSkillFolder(folder) && (await isSkillFolder(path));
                return { folder, path: found ? path : null };
            }),
        ),
    };
}
