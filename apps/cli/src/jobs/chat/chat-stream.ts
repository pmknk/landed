import { mcpInitWarnings, toolSummary } from '../agent/claude-stream';
import { rememberRunInit } from '../../mcp/worker-mcp-status';

// Reads one chat message's `claude -p --output-format stream-json --verbose
// --include-partial-messages`: the answer's text as it is written (`stream_event` text deltas;
// whole `assistant` messages when there are none), each tool Claude calls, its session, and
// the final `result` with its cost and turns.

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
const num = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** The final message of a run. */
export interface ChatResult {
    readonly subtype: string;
    readonly isError: boolean;
    readonly costUsd: number | null;
    readonly turns: number | null;
    readonly sessionId: string | null;
    readonly resultText: string | null;
    readonly errors: readonly string[];
}

export interface ChatStreamEvents {
    /** The whole answer so far, each time it grows. */
    readonly onText: (text: string) => void;
    /** Each tool Claude calls, by its name, with what it was called with. */
    readonly onTool: (name: string, input: unknown) => void;
    readonly log: (line: string) => void;
    /** A warning to show in the chat: an MCP server Claude Code could not connect. */
    readonly warn?: (line: string) => void;
    /** Told of every message of the run, parsed (its usage is counted from them). */
    readonly message?: (message: Record<string, unknown>) => void;
}

export class ChatStream {
    private answer = '';
    /** Whether text deltas arrive: whole messages then only repeat them. */
    private streaming = false;
    /** A new message started: its text goes after a blank line. */
    private newMessage = false;
    private sessionIdSeen: string | null = null;
    private resultSeen: ChatResult | null = null;

    constructor(private readonly events: ChatStreamEvents) {}

    get text(): string {
        return this.answer;
    }
    get sessionId(): string | null {
        return this.resultSeen?.sessionId ?? this.sessionIdSeen;
    }
    get result(): ChatResult | null {
        return this.resultSeen;
    }

    line(raw: string): void {
        const trimmed = raw.trim();
        if (trimmed === '') return;
        let message: unknown;
        try {
            message = JSON.parse(trimmed);
        } catch {
            this.events.log(trimmed);
            return;
        }
        if (!isRecord(message)) return;
        this.events.message?.(message);
        const sessionId = str(message['session_id']);
        if (sessionId) this.sessionIdSeen = sessionId;
        switch (message['type']) {
            case 'system':
                if (message['subtype'] === 'init') {
                    rememberRunInit(message);
                    this.events.log(
                        `Session ${sessionId ?? '?'} on ${str(message['model']) ?? '?'}`,
                    );
                    for (const warning of mcpInitWarnings(message)) {
                        this.events.log(`! ${warning}`);
                        this.events.warn?.(warning);
                    }
                }
                break;
            case 'stream_event':
                this.streamEvent(message['event']);
                break;
            case 'assistant':
                this.assistant(message['message']);
                break;
            case 'result':
                this.finish(message);
                break;
        }
    }

    private add(text: string): void {
        if (text === '') return;
        if (this.newMessage && this.answer !== '' && !this.answer.endsWith('\n\n')) {
            this.answer += this.answer.endsWith('\n') ? '\n' : '\n\n';
        }
        this.newMessage = false;
        this.answer += text;
        this.events.onText(this.answer);
    }

    private streamEvent(event: unknown): void {
        if (!isRecord(event)) return;
        if (event['type'] === 'message_start') {
            this.newMessage = true;
            return;
        }
        if (event['type'] !== 'content_block_delta') return;
        const delta = event['delta'];
        if (!isRecord(delta) || delta['type'] !== 'text_delta') return;
        this.streaming = true;
        this.add(str(delta['text']) ?? '');
    }

    private assistant(inner: unknown): void {
        const content = isRecord(inner) && Array.isArray(inner['content']) ? inner['content'] : [];
        if (!this.streaming) this.newMessage = true;
        for (const block of content) {
            if (!isRecord(block)) continue;
            if (block['type'] === 'text' && !this.streaming) {
                this.add(str(block['text']) ?? '');
            } else if (block['type'] === 'tool_use') {
                const name = str(block['name']) ?? 'tool';
                this.events.onTool(name, block['input']);
                if (!name.startsWith('mcp__'))
                    this.events.log(`→ ${toolSummary(name, block['input'])}`);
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
            this.events.log(
                `! Not allowed: ${toolSummary(str(denial['tool_name']) ?? 'tool', denial['tool_input'])}`,
            );
        }
        this.resultSeen = {
            subtype: str(message['subtype']) ?? 'unknown',
            isError: message['is_error'] === true,
            costUsd: num(message['total_cost_usd']) ?? null,
            turns: num(message['num_turns']) ?? null,
            sessionId: str(message['session_id']) ?? this.sessionIdSeen,
            resultText: str(message['result']) ?? null,
            errors,
        };
    }
}
