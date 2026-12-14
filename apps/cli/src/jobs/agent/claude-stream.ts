import { STRUCTURED_OUTPUT_TOOL, utf8Length, type RunLogEntry } from '@landed/contracts';
import { rememberRunInit } from '../../mcp/worker-mcp-status';

// Reads `claude -p --output-format stream-json --verbose`: one JSON message per line. The
// worker logs what the agent says and each tool it uses, keeps the session id, and reads the
// final `result` for its cost, turns and structured output.

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined =>
    typeof value === 'string' ? value : undefined;
const num = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** The final message of a run. */
export interface ClaudeResult {
    readonly subtype: string;
    readonly isError: boolean;
    readonly costUsd: number | null;
    readonly turns: number | null;
    readonly sessionId: string | null;
    readonly resultText: string | null;
    readonly structuredOutput: unknown;
    readonly errors: readonly string[];
}

export interface StreamEvents {
    readonly log: (line: string) => void;
    readonly status: (line: string) => void;
    /** Told of every tool the agent calls, with its input. */
    readonly toolUse?: (name: string, input: unknown) => void;
    /** Told of every message of the run, parsed (its usage is counted from them). */
    readonly message?: (message: Record<string, unknown>) => void;
    /**
     * Told of each entry of the run log: what the agent wrote, each tool it called (but the
     * structured answer) and what came back, whole (the run log masks and cuts it).
     */
    readonly entry?: (entry: RunLogEntry) => void;
}

/**
 * What Claude Code's `system/init` says of MCP servers that did not connect, one clear line
 * each: "MCP server atlassian failed to connect in Claude Code — its tools are unavailable in
 * this run." (`needs-auth`: it needs a browser sign-in).
 */
export function mcpInitWarnings(message: Record<string, unknown>): string[] {
    const servers = Array.isArray(message['mcp_servers']) ? message['mcp_servers'] : [];
    return servers.flatMap((server) => {
        if (!isRecord(server)) return [];
        const status = text(server['status']);
        if (status === undefined || status === 'connected' || status === 'pending') return [];
        const name = text(server['name']) ?? '?';
        const why =
            status === 'needs-auth'
                ? 'needs authentication (sign in with `claude` → /mcp on this worker)'
                : status === 'failed'
                  ? 'failed to connect'
                  : `is ${status}`;
        return [
            `MCP server ${name} ${why} in Claude Code — its tools are unavailable in this run.`,
        ];
    });
}

/** The longest summary of a tool's input in the log. */
const MAX_SUMMARY = 300;

const nowIso = () => new Date().toISOString();

const cut = (value: string, length = MAX_SUMMARY): string =>
    value.length > length ? `${value.slice(0, length - 1)}…` : value;

/** One line saying what a tool call does: the command, the file, the pattern, the URL. */
export function toolSummary(name: string, input: unknown): string {
    const args = isRecord(input) ? input : {};
    const first = (...keys: string[]) => keys.map((key) => text(args[key])).find(Boolean);
    let detail: string | undefined;
    switch (name) {
        case 'Bash':
            detail = first('command');
            break;
        case 'Read':
        case 'Write':
        case 'Edit':
        case 'NotebookEdit':
            detail = first('file_path', 'notebook_path');
            break;
        case 'Grep':
        case 'Glob':
            detail = [first('pattern'), first('path')].filter(Boolean).join(' in ');
            break;
        case 'WebFetch':
            detail = first('url');
            break;
        case 'WebSearch':
            detail = first('query');
            break;
        case 'Agent':
        case 'Task':
            detail = first('description', 'subagent_type');
            break;
        case 'Skill':
            detail = first('skill', 'command', 'name');
            break;
        default:
            detail = Object.keys(args).length === 0 ? undefined : JSON.stringify(args);
    }
    return detail ? `${name} ${cut(detail.replace(/\s+/g, ' '))}` : name;
}

/** The text of a tool result's content, which is a string or a list of text blocks. */
function resultText(content: unknown): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map((block) => (isRecord(block) ? (text(block['text']) ?? '') : ''))
            .join('\n');
    }
    return '';
}

/** Follows a run's stream, line by line. */
export class ClaudeStream {
    private sessionIdSeen: string | null = null;
    private resultSeen: ClaudeResult | null = null;
    private turns = 0;
    /** The `StructuredOutput` calls: the mechanism of the answer, not a step to log. */
    private readonly hiddenCalls = new Set<string>();
    /** Lines that were not JSON (kept for the error when the run fails). */
    readonly otherLines: string[] = [];

    constructor(private readonly events: StreamEvents) {}

    get sessionId(): string | null {
        return this.resultSeen?.sessionId ?? this.sessionIdSeen;
    }

    get result(): ClaudeResult | null {
        return this.resultSeen;
    }

    line(raw: string): void {
        const trimmed = raw.trim();
        if (trimmed === '') return;
        let message: unknown;
        try {
            message = JSON.parse(trimmed);
        } catch {
            this.otherLines.push(trimmed);
            if (this.otherLines.length > 50) this.otherLines.shift();
            this.events.log(trimmed);
            return;
        }
        if (!isRecord(message)) return;
        this.events.message?.(message);
        const sessionId = text(message['session_id']);
        if (sessionId) this.sessionIdSeen = sessionId;
        switch (message['type']) {
            case 'system':
                this.system(message);
                break;
            case 'assistant':
                this.assistant(message);
                break;
            case 'user':
                this.user(message);
                break;
            case 'result':
                this.finish(message);
                break;
        }
    }

    private system(message: Json): void {
        if (message['subtype'] !== 'init') return;
        rememberRunInit(message);
        const version = text(message['claude_code_version']);
        const model = text(message['model']);
        this.events.log(
            `Claude Code${version ? ` ${version}` : ''} started${model ? ` on ${model}` : ''}`,
        );
        for (const warning of mcpInitWarnings(message)) {
            this.events.log(`! ${warning}`);
            this.events.entry?.({ kind: 'note', at: nowIso(), level: 'warn', text: warning });
        }
        this.events.status('Agent started');
    }

    private assistant(message: Json): void {
        const inner = message['message'];
        const content = isRecord(inner) && Array.isArray(inner['content']) ? inner['content'] : [];
        this.turns += 1;
        for (const block of content) {
            if (!isRecord(block)) continue;
            if (block['type'] === 'text') {
                const said = text(block['text'])?.trim();
                if (said) {
                    this.events.entry?.({ kind: 'message', at: nowIso(), text: said });
                    this.events.log(said);
                    this.events.status(
                        `Turn ${this.turns} · ${cut(said.split('\n')[0] ?? '', 120)}`,
                    );
                }
            } else if (block['type'] === 'tool_use') {
                const name = text(block['name']) ?? 'tool';
                this.events.toolUse?.(name, block['input']);
                if (name === STRUCTURED_OUTPUT_TOOL) {
                    const id = text(block['id']);
                    if (id) this.hiddenCalls.add(id);
                    this.events.status('Giving its answer');
                    continue;
                }
                const summary = toolSummary(name, block['input']);
                this.events.entry?.({
                    kind: 'toolCall',
                    at: nowIso(),
                    callId: text(block['id']) ?? '',
                    tool: name,
                    summary: summary.slice(name.length).trim(),
                    input: JSON.stringify(block['input'] ?? {}),
                });
                this.events.log(`→ ${summary}`);
                this.events.status(`Turn ${this.turns} · ${summary}`);
            }
        }
    }

    private user(message: Json): void {
        const inner = message['message'];
        const content = isRecord(inner) && Array.isArray(inner['content']) ? inner['content'] : [];
        for (const block of content) {
            if (!isRecord(block) || block['type'] !== 'tool_result') continue;
            const id = text(block['tool_use_id']);
            if (id && !this.hiddenCalls.has(id)) {
                const whole = resultText(block['content']);
                this.events.entry?.({
                    kind: 'toolResult',
                    at: nowIso(),
                    callId: id,
                    text: whole,
                    isError: block['is_error'] === true,
                    truncated: false,
                    bytes: utf8Length(whole),
                });
            }
            if (id && this.hiddenCalls.has(id)) {
                if (block['is_error'] === true)
                    this.events.log(
                        '! The answer did not match the outputs; the agent tries again.',
                    );
                continue;
            }
            if (block['is_error'] === true) {
                const said = resultText(block['content']).trim().split('\n')[0] ?? '';
                this.events.log(`✗ ${cut(said || 'The tool failed.')}`);
            }
        }
    }

    private finish(message: Json): void {
        const errors = Array.isArray(message['errors'])
            ? message['errors'].map((error) =>
                  typeof error === 'string' ? error : JSON.stringify(error),
              )
            : [];
        const denials = Array.isArray(message['permission_denials'])
            ? message['permission_denials']
            : [];
        for (const denial of denials) {
            if (!isRecord(denial)) continue;
            this.events.entry?.({
                kind: 'note',
                at: nowIso(),
                level: 'warn',
                text: `Not allowed: ${toolSummary(text(denial['tool_name']) ?? 'tool', denial['tool_input'])}`,
            });
            this.events.log(
                `! Not allowed: ${toolSummary(text(denial['tool_name']) ?? 'tool', denial['tool_input'])}`,
            );
        }
        this.resultSeen = {
            subtype: text(message['subtype']) ?? 'unknown',
            isError: message['is_error'] === true,
            costUsd: num(message['total_cost_usd']) ?? null,
            turns: num(message['num_turns']) ?? null,
            sessionId: text(message['session_id']) ?? this.sessionIdSeen,
            resultText: text(message['result']) ?? null,
            structuredOutput: message['structured_output'],
            errors,
        };
    }
}
