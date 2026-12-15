import { agentFileToolNames } from './repo-agent';

// The MCP servers an agent file or a skill says it needs, from its frontmatter, so a pipeline
// step that runs it gets them (from the worker's own Claude Code config) without attaching
// them by hand. Both of these count:
//
// - a list of servers by name: `mcp_servers`, `mcpServers`, `mcp-servers` or `mcp`, as one
//   name, comma-separated names, `[a, b]` or a YAML list:
//       mcp_servers: atlassian
//       mcp-servers: [atlassian, sentry]
// - MCP tools in `tools` (agent files) or `allowed-tools` (skills): `mcp__<server>__*` or
//   `mcp__<server>` asks for the whole server, `mcp__<server>__<tool>` for that tool only.
//
// Landed agents attach servers in their settings; the skills they use count the same way.

/** One server an item needs: its name and the tools it names (null: every tool). */
export interface McpNeed {
    readonly server: string;
    readonly tools: readonly string[] | null;
}

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** The frontmatter keys that list servers by name (lower case). */
const SERVER_KEYS = new Set(['mcp_servers', 'mcpservers', 'mcp-servers', 'mcp']);
/** The frontmatter keys that list tools (lower case). */
const TOOL_KEYS = new Set(['tools', 'allowed-tools', 'allowed_tools', 'allowedtools']);

/** A server name Claude Code accepts: letters, digits, `_` and `-`. */
const SERVER_NAME = /^[A-Za-z0-9_-]{1,100}$/;

/** The frontmatter's fields, by lower-case key, with a YAML list's items joined by lines. */
function fieldsOf(text: string): Map<string, string> {
    const match = FRONTMATTER.exec(text);
    const fields = new Map<string, string>();
    if (!match) return fields;
    let last: string | null = null;
    for (const line of (match[1] ?? '').split(/\r?\n/)) {
        const field = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
        if (field?.[1] !== undefined) {
            last = field[1].toLowerCase();
            fields.set(last, field[2] ?? '');
        } else if (last !== null && /^\s+-\s*\S/.test(line)) {
            fields.set(last, `${fields.get(last) ?? ''}\n${line}`);
        }
    }
    return fields;
}

/** The MCP servers a SKILL.md or an agent file says it needs, each once. */
export function mcpNeedsOf(text: string): McpNeed[] {
    const fields = fieldsOf(text);
    const needs = new Map<string, string[] | null>();
    const all = (server: string) => needs.set(server, null);
    const tool = (server: string, name: string) => {
        const had = needs.get(server);
        if (had === null) return;
        needs.set(server, [...(had ?? []), name]);
    };
    for (const [key, value] of fields) {
        if (SERVER_KEYS.has(key)) {
            for (const name of agentFileToolNames(value)) if (SERVER_NAME.test(name)) all(name);
        }
        if (TOOL_KEYS.has(key)) {
            for (const name of agentFileToolNames(value)) {
                const mcp = /^mcp__([A-Za-z0-9_-]+?)(?:__(.+))?$/.exec(name.trim());
                if (mcp?.[1] === undefined) continue;
                const rest = mcp[2];
                if (rest === undefined || rest === '*' || rest === '') all(mcp[1]);
                else tool(mcp[1], rest);
            }
        }
    }
    return [...needs].map(([server, tools]) => ({
        server,
        tools: tools === null ? null : [...new Set(tools)],
    }));
}
