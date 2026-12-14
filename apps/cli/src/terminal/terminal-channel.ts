import {
    TERMINAL_FRAME_ID_BYTES,
    TERMINAL_KEEP_ALIVE_MINUTES,
    TERMINAL_SCROLLBACK_BYTES,
    TerminalToWorker,
    type TerminalFromWorker,
} from '@landed/contracts';
import { spawn as spawnPty, type IPty } from 'node-pty';
import WebSocket, { type RawData } from 'ws';
import { childEnv } from '../shared/child-process';
import { ensureSpawnHelper, messageOf } from './pty-helper';
import {
    gitBranch,
    shownFolder,
    terminalFolder,
    terminalProgram,
    TerminalOpenError,
} from './terminal-folder';

// The worker's terminal channel (`--allow-terminal` only): one outbound WebSocket to
// `<api>/worker-api/terminal` with the worker's token, so a worker behind NAT can serve
// terminals. Each session is a pty in a checked folder with the worker's environment (without
// its token). Output goes to the API only while someone watches; the last 200 KB are kept and
// replayed when someone attaches again. A session nobody watches for 30 minutes is killed, and
// every session is killed when the worker stops. Nothing of a terminal's bytes is printed.

const KEEP_ALIVE_MS = TERMINAL_KEEP_ALIVE_MINUTES * 60_000;
/** The biggest frame of replayed scrollback. */
const REPLAY_CHUNK_BYTES = 64 * 1024;
/** Output is paused while this much waits to go out, and resumed below the low mark. */
const HIGH_WATER_BYTES = 1024 * 1024;
const LOW_WATER_BYTES = 256 * 1024;
const FIRST_RETRY_MS = 1_000;
const LONGEST_RETRY_MS = 30_000;

class PtySession {
    private readonly chunks: Buffer[] = [];
    private size = 0;
    attached = false;
    private idleTimer: NodeJS.Timeout | undefined;

    constructor(
        readonly id: string,
        readonly pty: IPty,
        private readonly onIdle: () => void,
    ) {
        this.startIdle();
    }

    /** Keeps the output's last `TERMINAL_SCROLLBACK_BYTES`. */
    remember(bytes: Buffer): void {
        this.chunks.push(bytes);
        this.size += bytes.length;
        while (this.size > TERMINAL_SCROLLBACK_BYTES && this.chunks.length > 0) {
            const first = this.chunks[0] as Buffer;
            const over = this.size - TERMINAL_SCROLLBACK_BYTES;
            if (first.length <= over) {
                this.chunks.shift();
                this.size -= first.length;
            } else {
                this.chunks[0] = first.subarray(over);
                this.size -= over;
            }
        }
    }

    scrollback(): Buffer {
        return Buffer.concat(this.chunks);
    }

    attach(): void {
        this.attached = true;
        if (this.idleTimer) clearTimeout(this.idleTimer);
        this.idleTimer = undefined;
    }

    detach(): void {
        this.attached = false;
        this.startIdle();
    }

    stop(): void {
        if (this.idleTimer) clearTimeout(this.idleTimer);
        try {
            this.pty.kill();
        } catch {
            // Already gone.
        }
    }

    private startIdle(): void {
        if (this.idleTimer) clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(this.onIdle, KEEP_ALIVE_MS);
        this.idleTimer.unref();
    }
}

export interface TerminalChannelOptions {
    /** The API's base URL (`http(s)://…/api`). */
    readonly api: string;
    /** The worker's token: a secret, only ever sent as the bearer token. */
    readonly token: string;
    readonly userAgent: string;
    /** Aborted when the worker stops: the channel closes and every session is killed. */
    readonly stop: AbortSignal;
}

/** Runs the terminal channel until the worker stops; reconnects while Landed is away. */
export class TerminalChannel {
    private readonly sessions = new Map<string, PtySession>();
    private socket: WebSocket | null = null;
    private retryMs = FIRST_RETRY_MS;
    private paused = false;
    private drainTimer: NodeJS.Timeout | undefined;
    private refused = false;

    constructor(private readonly options: TerminalChannelOptions) {
        options.stop.addEventListener('abort', () => this.shutDown(), { once: true });
    }

    start(): void {
        if (this.options.stop.aborted || this.refused) return;
        const url = `${this.options.api.replace(/^http/, 'ws')}/worker-api/terminal`;
        const socket = new WebSocket(url, {
            headers: {
                authorization: `Bearer ${this.options.token}`,
                'user-agent': this.options.userAgent,
            },
            maxPayload: 1024 * 1024,
        });
        this.socket = socket;
        socket.on('open', () => {
            this.retryMs = FIRST_RETRY_MS;
            console.log('✓ Terminal channel connected');
            this.send({ type: 'hello', sessions: [...this.sessions.keys()] });
        });
        socket.on('message', (data, isBinary) => {
            if (isBinary) this.onInput(bytesOf(data));
            else this.onControl(bytesOf(data).toString('utf8'));
        });
        socket.on('unexpected-response', (_req, res) => {
            if (res.statusCode === 401) {
                this.refused = true;
                console.error('✗ Terminal channel refused: the worker token is not accepted.');
            }
            socket.terminate();
        });
        socket.on('error', () => undefined);
        socket.on('close', () => {
            if (this.socket !== socket) return;
            this.socket = null;
            // Nobody can watch while the channel is down: each session's 30 minutes start.
            for (const session of this.sessions.values()) {
                if (session.attached) session.detach();
            }
            if (this.options.stop.aborted || this.refused) return;
            const wait = this.retryMs;
            this.retryMs = Math.min(this.retryMs * 2, LONGEST_RETRY_MS);
            setTimeout(() => this.start(), wait).unref();
        });
    }

    private shutDown(): void {
        for (const session of this.sessions.values()) session.stop();
        this.sessions.clear();
        this.socket?.close(1001, 'worker stopping');
        this.socket = null;
    }

    private send(message: TerminalFromWorker): void {
        if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
    }

    private sendBytes(sessionId: string, bytes: Buffer): void {
        const socket = this.socket;
        if (socket?.readyState !== WebSocket.OPEN) return;
        socket.send(Buffer.concat([Buffer.from(sessionId, 'latin1'), bytes]), { binary: true });
        if (!this.paused && socket.bufferedAmount > HIGH_WATER_BYTES) this.pause();
    }

    /** Stops reading the ptys until what waits to go out drains. */
    private pause(): void {
        this.paused = true;
        for (const session of this.sessions.values()) session.pty.pause();
        this.drainTimer = setInterval(() => {
            if ((this.socket?.bufferedAmount ?? 0) > LOW_WATER_BYTES) return;
            clearInterval(this.drainTimer);
            this.paused = false;
            for (const session of this.sessions.values()) session.pty.resume();
        }, 50);
    }

    private onInput(frame: Buffer): void {
        if (frame.length <= TERMINAL_FRAME_ID_BYTES) return;
        const id = frame.subarray(0, TERMINAL_FRAME_ID_BYTES).toString('latin1');
        this.sessions.get(id)?.pty.write(frame.subarray(TERMINAL_FRAME_ID_BYTES).toString('utf8'));
    }

    private onControl(text: string): void {
        let parsed;
        try {
            parsed = TerminalToWorker.safeParse(JSON.parse(text));
        } catch {
            return;
        }
        if (!parsed.success) return;
        const message = parsed.data;
        const session = this.sessions.get(message.sessionId);
        switch (message.type) {
            case 'open':
                void this.open(message);
                return;
            case 'attach': {
                if (session === undefined) {
                    this.send({
                        type: 'exited',
                        sessionId: message.sessionId,
                        exitCode: null,
                        why: 'ended',
                    });
                    return;
                }
                session.attach();
                const scrollback = session.scrollback();
                for (let at = 0; at < scrollback.length; at += REPLAY_CHUNK_BYTES) {
                    this.sendBytes(session.id, scrollback.subarray(at, at + REPLAY_CHUNK_BYTES));
                }
                return;
            }
            case 'detach':
                session?.detach();
                return;
            case 'resize':
                try {
                    session?.pty.resize(message.cols, message.rows);
                } catch {
                    // The pty just exited.
                }
                return;
            case 'end':
                if (session === undefined) return;
                this.sessions.delete(session.id);
                session.stop();
                this.send({ type: 'exited', sessionId: session.id, exitCode: null, why: 'ended' });
                return;
        }
    }

    private async open(message: Extract<TerminalToWorker, { type: 'open' }>): Promise<void> {
        const { sessionId } = message;
        if (this.sessions.has(sessionId)) return;
        try {
            const folder = await terminalFolder(message.target, message.repositoryFolders);
            const program = await terminalProgram(message.start, message.resumeSessionId);
            await ensureSpawnHelper();
            let pty: IPty;
            try {
                // On Windows node-pty uses ConPTY (Windows 10 1809 and later); `program.file` is
                // always a full path, as ConPTY does not search PATH for a bare name with no
                // extension.
                pty = spawnPty(program.file, [...program.args], {
                    name: 'xterm-256color',
                    cols: message.cols,
                    rows: message.rows,
                    cwd: folder,
                    env: childEnv({
                        TERM: 'xterm-256color',
                        COLORTERM: 'truecolor',
                        LANDED_TERMINAL: '1',
                    }) as Record<string, string>,
                });
            } catch (error) {
                console.error(`✗ Terminal did not start ${program.file}: ${messageOf(error)}`);
                throw new TerminalOpenError(
                    `${program.label} (${program.file}) could not be started on this machine: ${messageOf(error)}`,
                );
            }
            const session = new PtySession(sessionId, pty, () => {
                if (this.sessions.get(sessionId) !== session) return;
                this.sessions.delete(sessionId);
                session.stop();
                this.send({ type: 'exited', sessionId, exitCode: null, why: 'idle' });
            });
            this.sessions.set(sessionId, session);
            if (this.paused) pty.pause();
            pty.onData((data) => {
                const bytes = Buffer.from(data, 'utf8');
                session.remember(bytes);
                if (session.attached) this.sendBytes(sessionId, bytes);
            });
            pty.onExit(({ exitCode }) => {
                if (this.sessions.get(sessionId) !== session) return;
                this.sessions.delete(sessionId);
                session.stop();
                this.send({ type: 'exited', sessionId, exitCode, why: 'exit' });
            });
            this.send({
                type: 'opened',
                sessionId,
                label: program.label,
                folder: shownFolder(folder),
                branch: await gitBranch(folder),
            });
        } catch (error) {
            const reason =
                error instanceof TerminalOpenError
                    ? error.message
                    : `The terminal could not be started on this machine: ${messageOf(error)}`;
            if (!(error instanceof TerminalOpenError)) {
                console.error(`✗ Terminal did not start: ${messageOf(error)}`);
            }
            this.send({ type: 'openFailed', sessionId, reason });
        }
    }
}

function bytesOf(data: RawData): Buffer {
    if (Buffer.isBuffer(data)) return data;
    if (Array.isArray(data)) return Buffer.concat(data);
    return Buffer.from(data);
}
