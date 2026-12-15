import { lstat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
    mcpNeedsOf,
    REPO_SKILLS_DIR,
    SKILL_FILE_NAME,
    type AgentJobSpec,
    type JobWorkerMcpServer,
} from '@landed/contracts';
import { findClaudeMcpServer, type KnownRepository } from '../../mcp/claude-mcp-config';
import type { RepoWorktree } from '../workspace';

// The MCP servers a step's agent and skills say they need (contracts `library/mcp-needs.ts`:
// `mcp_servers:` / `mcp-servers:` / `mcp:` and `mcp__<server>…` tools in their frontmatter),
// attached to the step from THIS worker's own Claude Code config, the way servers from workers
// are attached (`runMcpServersOf` copies the definition as it is there, so a server that signs
// in through Claude Code keeps its sign-in: Claude Code keys its stored OAuth tokens by the
// server's name, type, URL and headers, in the same config folder). A server the worker does not
// have is a clear line in the step's log, never a silent skip.

/** The longest SKILL.md read for its needs. */
const MAX_SKILL_MD_BYTES = 256 * 1024;

/** Something that may name servers: what the log calls it, and its text. */
export interface McpNeedSource {
    /** `agent jira-ticket-fetcher`, `skill jira-integration`. */
    readonly label: string;
    readonly text: string;
}

/** A plain file's text, or null (missing, a link, too large). */
async function textOf(path: string): Promise<string | null> {
    const info = await lstat(path).catch(() => null);
    if (info === null || !info.isFile() || info.size > MAX_SKILL_MD_BYTES) return null;
    return readFile(path, 'utf8').catch(() => null);
}

/**
 * The step's skills as need sources: its Landed skills (their frontmatter), its repository
 * skills from the ticket's worktrees, and a machine agent's skills from `~/.claude/skills`.
 */
export async function skillNeedSources(
    spec: Pick<AgentJobSpec, 'skills' | 'repoSkills'>,
    repos: readonly RepoWorktree[],
    machineSkills: readonly { readonly folder: string; readonly path: string }[],
): Promise<McpNeedSource[]> {
    const sources: McpNeedSource[] = spec.skills.map((skill) => ({
        label: `skill ${skill.folderName}`,
        text: `---\n${skill.extraFrontmatter ?? ''}\n---\n`,
    }));
    for (const { repositoryKey, folder } of spec.repoSkills) {
        const repo = repos.find((one) => one.repository.key === repositoryKey);
        if (repo === undefined) continue;
        const text = await textOf(join(repo.cwd, REPO_SKILLS_DIR, folder, SKILL_FILE_NAME));
        if (text !== null) sources.push({ label: `skill ${folder} (${repositoryKey})`, text });
    }
    for (const { folder, path } of machineSkills) {
        const text = await textOf(join(path, SKILL_FILE_NAME));
        if (text !== null) sources.push({ label: `skill ${folder}`, text });
    }
    return sources;
}

/**
 * The spec with each server its sources need and it does not have yet added as a server from
 * workers ("all tools", or "only" the tools they name), when THIS worker's Claude Code has it;
 * the others are logged (and noted) as not available here.
 */
export async function withNeededMcpServers(
    spec: AgentJobSpec,
    sources: readonly McpNeedSource[],
    where: {
        readonly repositories: readonly KnownRepository[];
        /** Servers the run has already from elsewhere (a repository's `.mcp.json`). */
        readonly present: readonly string[];
        readonly workerName: string;
        readonly log: (line: string) => void;
        readonly warn: (line: string) => void;
    },
): Promise<AgentJobSpec> {
    const wanted = new Map<string, { tools: string[] | null; by: string[] }>();
    for (const source of sources) {
        for (const need of mcpNeedsOf(source.text)) {
            const had = wanted.get(need.server);
            const tools =
                had === undefined
                    ? need.tools === null
                        ? null
                        : [...need.tools]
                    : had.tools === null || need.tools === null
                      ? null
                      : [...new Set([...had.tools, ...need.tools])];
            wanted.set(need.server, { tools, by: [...(had?.by ?? []), source.label] });
        }
    }
    if (wanted.size === 0) return spec;
    const has = new Set([
        ...spec.mcpServers.map(({ server }) => server.name),
        ...spec.workerMcpServers.map(({ name }) => name),
        ...where.present,
    ]);
    const added: JobWorkerMcpServer[] = [];
    for (const [server, { tools, by }] of wanted) {
        const who = by.join(', ');
        if (has.has(server)) {
            where.log(`MCP server ${server}: needed by ${who}; the step has it already`);
            continue;
        }
        const found = await findClaudeMcpServer(server, where.repositories);
        if (found === null) {
            where.warn(
                `${who} needs MCP server ${server}, not available on worker ${where.workerName} (its Claude Code has no server of that name): its tools are missing from this step`,
            );
            continue;
        }
        added.push({
            name: server,
            filter: tools === null ? { mode: 'all', tools: [] } : { mode: 'only', tools },
            knownTools: null,
            enabled: true,
        });
        where.log(
            `MCP server ${server}: attached because ${who} needs it (${tools === null ? 'all tools' : `only ${tools.join(', ')}`}; from Claude Code on ${where.workerName}, ${found.scope})`,
        );
    }
    return added.length === 0
        ? spec
        : { ...spec, workerMcpServers: [...spec.workerMcpServers, ...added] };
}
