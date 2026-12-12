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
    type AgentJobSpec,
} from '@landed/contracts';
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
    const file = parseAgentFile(await readFile(real, 'utf8'));
    const model = repoAgentModelOf(file.model);
    const tools = repoAgentAllowedTools(file.tools, agentToolNamesOf(spec));
    const edits = tools.allowed.some((tool) => /^(Edit|Write)\b/.test(tool));
    const name = (file.name ?? ref.name).slice(0, MAX_AGENT_NAME_LENGTH);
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
    const builtIn = tools.allowed.filter((tool) => !tool.startsWith('mcp__') && tool !== 'Skill');
    const summary = [
        `Repository agent: ${name} (${shown} @ ${repo.branch})`,
        `model ${agent.model}${model === null ? ` (the file says ${file.model ?? 'none'}: default)` : ''}`,
        `tools ${builtIn.join(', ') || 'none'}`,
        ...(tools.leftOut.length > 0 ? [`left out: ${tools.leftOut.join(', ')}`] : []),
    ].join(' · ');
    // A file without `tools` runs read only (Claude Code would give it every tool).
    const notes =
        file.tools === null
            ? [`No tools listed in ${shown}: read only (${REPO_AGENT_READ_ONLY_TOOLS.join(', ')})`]
            : [];
    return { spec: { ...spec, agent }, allowedTools: tools.allowed, summary, notes };
}
