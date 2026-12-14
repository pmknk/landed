import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { WorkerMcpServerName, type WorkerMcpTransport } from '@landed/contracts';
import { sameFolder } from './command-path';

// The MCP servers Claude Code itself is set up with on this machine (`claude mcp add`):
//   user scope    `~/.claude.json` → `mcpServers`
//   local scope   `~/.claude.json` → `projects[<folder>].mcpServers` (one project's, private)
//   project scope `<folder>/.mcp.json` → `mcpServers` (checked into the repository)
// (`$CLAUDE_CONFIG_DIR/.claude.json` when that variable is set; on Windows `~` is
// `%USERPROFILE%`, which `homedir()` gives.) The files are read here and
// nothing else: no `claude mcp list` (it would start every server). A definition (command,
// arguments, URL, env, headers) NEVER leaves this machine and is never logged: Landed learns a
// server's name, scope and transport only.

/** A server as Claude Code's config has it, with its definition (kept on this machine). */
export interface ClaudeMcpServer {
    readonly name: string;
    /** `user`, or `repo:<key>` for a repository Landed knows on this worker. */
    readonly scope: string;
    readonly transport: WorkerMcpTransport;
    /** Where it was found, for this machine's own log only: `~/.claude.json`, `.mcp.json`. */
    readonly source: 'user' | 'local' | 'project';
    /** The definition as Claude Code reads it: `{type?, command, args, env}` or `{type, url, headers}`. */
    readonly definition: Readonly<Record<string, unknown>>;
    /** The folder a project server belongs to (its cwd when it is started); null for user. */
    readonly folder: string | null;
}

/** A repository Landed knows on this worker: its key and folder. */
export interface KnownRepository {
    readonly key: string;
    readonly folder: string;
}

/** `~/.claude.json`, or `$CLAUDE_CONFIG_DIR/.claude.json`. */
export function claudeConfigPath(): string {
    const dir = process.env['CLAUDE_CONFIG_DIR'];
    return dir !== undefined && dir !== ''
        ? join(dir, '.claude.json')
        : join(homedir(), '.claude.json');
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

async function readJson(path: string): Promise<Record<string, unknown> | null> {
    try {
        const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
        return isRecord(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

/** How Claude Code reaches a server, from its definition. */
function transportOf(definition: Record<string, unknown>): WorkerMcpTransport {
    const type = definition['type'];
    if (type === 'stdio' || type === 'http' || type === 'sse') return type;
    if (type === undefined && typeof definition['command'] === 'string') return 'stdio';
    if (type === 'streamable-http') return 'http';
    return 'other';
}

/** The servers of one `mcpServers` object whose names can be MCP tool prefixes. */
function serversOf(
    servers: unknown,
    scope: string,
    source: ClaudeMcpServer['source'],
    folder: string | null,
): ClaudeMcpServer[] {
    if (!isRecord(servers)) return [];
    return Object.entries(servers).flatMap(([name, definition]) =>
        isRecord(definition) && WorkerMcpServerName.safeParse(name).success
            ? [{ name, scope, transport: transportOf(definition), source, definition, folder }]
            : [],
    );
}

/** The `projects` entry of `~/.claude.json` for a folder (keys are absolute paths). */
function projectEntry(config: Record<string, unknown> | null, folder: string): unknown {
    const projects = config?.['projects'];
    if (!isRecord(projects)) return undefined;
    // Windows keys may use either slash and another letter case than Landed's folder.
    const key = Object.keys(projects).find((one) => sameFolder(one, folder, process.platform));
    return key === undefined ? undefined : projects[key];
}

/**
 * Every MCP server Claude Code has on this machine for Landed: the user scope, and for each
 * repository Landed knows here its local (`projects[<folder>]`) and project (`.mcp.json`)
 * servers. A name in more than one place is listed once per place.
 */
export async function readClaudeMcpServers(
    repositories: readonly KnownRepository[],
): Promise<ClaudeMcpServer[]> {
    const config = await readJson(claudeConfigPath());
    const out = serversOf(config?.['mcpServers'], 'user', 'user', null);
    for (const repository of repositories) {
        const scope = `repo:${repository.key}`;
        const entry = projectEntry(config, repository.folder);
        if (isRecord(entry)) {
            out.push(...serversOf(entry['mcpServers'], scope, 'local', repository.folder));
        }
        const file = await readJson(join(repository.folder, '.mcp.json'));
        out.push(...serversOf(file?.['mcpServers'], scope, 'project', repository.folder));
    }
    return out;
}

/** The servers of a `.mcp.json` file (a ticket's worktree), by name. */
export async function readMcpJson(folder: string): Promise<ClaudeMcpServer[]> {
    const file = await readJson(join(folder, '.mcp.json'));
    return serversOf(file?.['mcpServers'], 'repo', 'project', folder);
}

/**
 * Where a run finds a server from workers by name: the job's repositories' local and project
 * servers (Claude Code's own order: local, then project), then the user scope.
 */
export async function findClaudeMcpServer(
    name: string,
    repositories: readonly KnownRepository[],
): Promise<ClaudeMcpServer | null> {
    const all = await readClaudeMcpServers(repositories);
    const order = (one: ClaudeMcpServer): number =>
        one.source === 'local' ? 0 : one.source === 'project' ? 1 : 2;
    return all.filter((one) => one.name === name).sort((a, b) => order(a) - order(b))[0] ?? null;
}

/** A fingerprint of the config files' change times: a change means "read again". */
export async function configFingerprint(repositories: readonly KnownRepository[]): Promise<string> {
    const paths = [
        claudeConfigPath(),
        ...repositories.map(({ folder }) => join(folder, '.mcp.json')),
    ];
    const times = await Promise.all(
        paths.map((path) =>
            stat(path).then(
                (info) => `${info.mtimeMs}:${info.size}`,
                () => '-',
            ),
        ),
    );
    return times.join('|');
}

/** `${VAR}` and `${VAR:-default}` in a string, as Claude Code expands them. */
function expand(text: string, env: NodeJS.ProcessEnv): string {
    return text.replace(
        /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g,
        (_all, name: string, fallback?: string) => {
            const value = env[name];
            return value !== undefined && value !== '' ? value : (fallback ?? '');
        },
    );
}

/** A definition with every `${VAR}` expanded (strings, string lists and string maps). */
export function expandDefinition(
    definition: Readonly<Record<string, unknown>>,
    env: NodeJS.ProcessEnv,
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(definition)) {
        if (typeof value === 'string') out[key] = expand(value, env);
        else if (Array.isArray(value)) {
            out[key] = value.map((one) => (typeof one === 'string' ? expand(one, env) : one));
        } else if (isRecord(value)) {
            out[key] = Object.fromEntries(
                Object.entries(value).map(([k, v]) => [
                    k,
                    typeof v === 'string' ? expand(v, env) : v,
                ]),
            );
        } else out[key] = value;
    }
    return out;
}

/** Every text of a definition (command, arguments, URL, env and header values), to mask. */
export function definitionTexts(definition: Readonly<Record<string, unknown>>): string[] {
    const texts: string[] = [];
    const add = (value: unknown) => {
        if (typeof value === 'string' && value.length >= 4) texts.push(value);
        else if (Array.isArray(value)) value.forEach(add);
        else if (isRecord(value)) Object.values(value).forEach(add);
    };
    for (const [key, value] of Object.entries(definition)) if (key !== 'type') add(value);
    return [...new Set(texts)].sort((a, b) => b.length - a.length);
}
