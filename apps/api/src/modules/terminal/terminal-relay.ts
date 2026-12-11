import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import {
    Inject,
    Injectable,
    Logger,
    type OnApplicationBootstrap,
    type OnModuleDestroy,
} from '@nestjs/common';
import { HttpAdapterHost, ModuleRef } from '@nestjs/core';
import {
    MAX_TERMINAL_INPUT_BYTES,
    TERMINAL_FRAME_ID_BYTES,
    TerminalClientMessage,
    TerminalCloseCode,
    TerminalFromWorker,
    type TerminalServerMessage,
    type TerminalSize,
    type TerminalStart,
    type TerminalStreamState,
    type TerminalTarget,
    type TerminalToWorker,
} from '@landed/contracts';
import { AuthenticateSession } from '@landed/identity';
import {
    AuthenticateWorker,
    AuthorizeTerminalStream,
    RecordTerminalSessions,
    TerminalRefused,
    type OpenedTerminal,
    type TerminalRelay,
} from '@landed/worker';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { SESSION_COOKIE } from '../../common/auth/session-cookie';
import type { AppConfig } from '../../common/config/config.schema';
import { APP_CONFIG } from '../../common/tokens';

// The terminal relay: workers (behind NAT) keep one outbound WebSocket each to
// `/api/worker-api/terminal`, authenticated with their token; browsers open one WebSocket per
// session to `/api/workspaces/:workspaceId/workers/:workerId/terminals/:sessionId/stream`,
// authenticated with the session cookie and an exact Origin check. The relay moves bytes
// between the two and never keeps, inspects or logs them. Worker frames: binary = 36 ASCII bytes
// of session id, then the bytes; text = JSON control (`TerminalToWorker`/`TerminalFromWorker`).
// One viewer per session: a new one replaces the old (closed with 4409). It lives in this
// process: a deployment with several API instances needs sticky routing of both sockets.

const WORKER_PATH = '/api/worker-api/terminal';
const STREAM_PATH =
    /^\/api\/workspaces\/([0-9a-f-]{36})\/workers\/([0-9a-f-]{36})\/terminals\/([0-9a-f-]{36})\/stream$/i;

/** How long the worker gets to answer an open. */
const OPEN_TIMEOUT_MS = 10_000;
/** How often both kinds of socket are pinged; one that missed a pong is dropped. */
const PING_MS = 25_000;
/** The largest frame either side may send (a worker's replay is sent in smaller chunks). */
const MAX_FRAME_BYTES = 1024 * 1024;

interface WorkerChannel {
    readonly socket: WebSocket;
    readonly workerId: string;
}

interface Viewer {
    readonly socket: WebSocket;
    readonly workerId: string;
}

interface PendingOpen {
    readonly workerId: string;
    readonly resolve: (opened: OpenedTerminal) => void;
    readonly reject: (error: Error) => void;
    readonly timer: NodeJS.Timeout;
}

/** The value of one cookie of a raw `Cookie` header; undefined when it is not there. */
function cookieOf(header: string | undefined, name: string): string | undefined {
    for (const part of (header ?? '').split(';')) {
        const index = part.indexOf('=');
        if (index < 0) continue;
        if (part.slice(0, index).trim() !== name) continue;
        const value = part.slice(index + 1).trim();
        try {
            return decodeURIComponent(value) || undefined;
        } catch {
            return undefined;
        }
    }
    return undefined;
}

/** The token of `Authorization: Bearer <token>`; undefined without one. */
function bearerTokenOf(req: IncomingMessage): string | undefined {
    return /^Bearer +(\S+)$/i.exec(req.headers.authorization?.trim() ?? '')?.[1];
}

/** Refuses an upgrade with a bare HTTP status; nothing about why. */
function refuse(socket: Duplex, status: 401 | 403 | 404): void {
    const text = { 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found' }[status];
    socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
}

/** Bytes of one frame, whatever shape `ws` handed them in. */
function bytesOf(data: RawData): Buffer {
    if (Buffer.isBuffer(data)) return data;
    if (Array.isArray(data)) return Buffer.concat(data);
    return Buffer.from(data);
}

@Injectable()
export class WsTerminalRelay implements TerminalRelay, OnApplicationBootstrap, OnModuleDestroy {
    private readonly logger = new Logger('TerminalRelay');
    private readonly wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME_BYTES });
    private readonly channels = new Map<string, WorkerChannel>();
    private readonly viewers = new Map<string, Viewer>();
    private readonly pending = new Map<string, PendingOpen>();
    private readonly alive = new WeakSet<WebSocket>();
    private pinger: NodeJS.Timeout | undefined;
    private server: Server | undefined;
    private readonly onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
        void this.upgrade(req, socket, head).catch(() => {
            if (!socket.destroyed) refuse(socket, 401);
        });
    };

    constructor(
        private readonly adapterHost: HttpAdapterHost,
        @Inject(APP_CONFIG) private readonly config: AppConfig,
        private readonly authenticateWorker: AuthenticateWorker,
        private readonly authenticateSession: AuthenticateSession,
        // Read lazily: the terminal use cases themselves depend on this relay.
        private readonly moduleRef: ModuleRef,
        private readonly recordSessions: RecordTerminalSessions,
    ) {}

    onApplicationBootstrap(): void {
        this.server = this.adapterHost.httpAdapter.getHttpServer() as Server;
        this.server.on('upgrade', this.onUpgrade);
        this.pinger = setInterval(() => this.ping(), PING_MS);
        this.pinger.unref();
    }

    onModuleDestroy(): void {
        this.server?.off('upgrade', this.onUpgrade);
        if (this.pinger) clearInterval(this.pinger);
        for (const client of this.wss.clients) client.terminate();
        this.wss.close();
    }

    isConnected(workerId: string): boolean {
        return this.channels.has(workerId);
    }

    open(
        workerId: string,
        request: {
            sessionId: string;
            target: TerminalTarget;
            start: TerminalStart;
            resumeSessionId: string | null;
            repositoryFolders: readonly string[];
        } & TerminalSize,
    ): Promise<OpenedTerminal> {
        const channel = this.channels.get(workerId);
        if (channel === undefined) return Promise.reject(new Error('not connected'));
        return new Promise<OpenedTerminal>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(request.sessionId);
                reject(new Error('no answer'));
            }, OPEN_TIMEOUT_MS);
            this.pending.set(request.sessionId, { workerId, resolve, reject, timer });
            this.toWorker(channel, {
                type: 'open',
                sessionId: request.sessionId,
                target: request.target,
                start: request.start,
                resumeSessionId: request.resumeSessionId,
                repositoryFolders: [...request.repositoryFolders],
                cols: request.cols,
                rows: request.rows,
            });
        });
    }

    end(workerId: string, sessionId: string): void {
        const channel = this.channels.get(workerId);
        if (channel) this.toWorker(channel, { type: 'end', sessionId });
        this.closeViewer(sessionId, 'ended', TerminalCloseCode.Ended);
    }

    private async upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
        const path = new URL(req.url ?? '/', 'http://relay').pathname;
        if (path === WORKER_PATH) {
            const worker = await this.authenticateWorker.execute({ token: bearerTokenOf(req) });
            this.wss.handleUpgrade(req, socket, head, (ws) =>
                this.acceptWorker(ws, worker.workerId),
            );
            return;
        }
        const match = STREAM_PATH.exec(path);
        if (match === null) {
            refuse(socket, 404);
            return;
        }
        // A cross-site page must not borrow the session cookie: the Origin must be the app's.
        if (req.headers.origin !== this.config.publicUrl) {
            refuse(socket, 403);
            return;
        }
        const token = cookieOf(req.headers.cookie, SESSION_COOKIE);
        if (token === undefined) {
            refuse(socket, 401);
            return;
        }
        const { userId } = await this.authenticateSession.execute({ token });
        const [, workspaceId = '', workerId = '', sessionId = ''] = match;
        let allowed = true;
        try {
            await this.moduleRef
                .get(AuthorizeTerminalStream, { strict: false })
                .execute({ userId, workspaceId, workerId, sessionId });
        } catch {
            allowed = false;
        }
        this.wss.handleUpgrade(req, socket, head, (ws) => {
            if (!allowed) {
                this.status(ws, 'ended');
                ws.close(TerminalCloseCode.Ended, 'ended');
                return;
            }
            this.acceptViewer(ws, workerId, sessionId);
        });
    }

    private acceptWorker(ws: WebSocket, workerId: string): void {
        this.track(ws);
        const previous = this.channels.get(workerId);
        if (previous) previous.socket.close(4000, 'replaced');
        const channel: WorkerChannel = { socket: ws, workerId };
        this.channels.set(workerId, channel);
        ws.on('message', (data, isBinary) => {
            if (this.channels.get(workerId) !== channel) return;
            if (isBinary) this.fromWorkerBytes(workerId, bytesOf(data));
            else this.fromWorkerControl(channel, bytesOf(data).toString('utf8'));
        });
        ws.on('close', () => {
            if (this.channels.get(workerId) !== channel) return;
            this.channels.delete(workerId);
            for (const [sessionId, pending] of this.pending) {
                if (pending.workerId !== workerId) continue;
                clearTimeout(pending.timer);
                this.pending.delete(sessionId);
                pending.reject(new Error('worker left'));
            }
            for (const [sessionId, viewer] of this.viewers) {
                if (viewer.workerId !== workerId) continue;
                this.closeViewer(sessionId, 'workerGone', 1012);
            }
        });
        ws.on('error', () => undefined);
    }

    private fromWorkerBytes(workerId: string, frame: Buffer): void {
        if (frame.length <= TERMINAL_FRAME_ID_BYTES) return;
        const sessionId = frame.subarray(0, TERMINAL_FRAME_ID_BYTES).toString('latin1');
        const viewer = this.viewers.get(sessionId);
        if (viewer === undefined || viewer.workerId !== workerId) return;
        viewer.socket.send(frame.subarray(TERMINAL_FRAME_ID_BYTES), { binary: true });
    }

    private fromWorkerControl(channel: WorkerChannel, text: string): void {
        let parsed;
        try {
            parsed = TerminalFromWorker.safeParse(JSON.parse(text));
        } catch {
            return;
        }
        if (!parsed.success) return;
        const message = parsed.data;
        const { workerId } = channel;
        switch (message.type) {
            case 'hello':
                void this.recordSessions
                    .running(workerId, message.sessions)
                    .catch(() => this.logger.warn('Could not record a worker’s terminal sessions'));
                // A viewer that was waiting for the worker to come back attaches again.
                for (const [sessionId, viewer] of this.viewers) {
                    if (viewer.workerId === workerId) {
                        this.toWorker(channel, { type: 'attach', sessionId });
                    }
                }
                return;
            case 'opened':
            case 'openFailed': {
                const pending = this.pending.get(message.sessionId);
                if (pending === undefined || pending.workerId !== workerId) return;
                clearTimeout(pending.timer);
                this.pending.delete(message.sessionId);
                if (message.type === 'opened') {
                    pending.resolve({
                        label: message.label,
                        folder: message.folder,
                        branch: message.branch,
                    });
                } else {
                    pending.reject(new TerminalRefused(message.reason));
                }
                return;
            }
            case 'exited':
                void this.recordSessions
                    .ended(workerId, message.sessionId)
                    .catch(() => this.logger.warn('Could not record a terminal session’s end'));
                if (this.viewers.get(message.sessionId)?.workerId === workerId) {
                    this.closeViewer(
                        message.sessionId,
                        'exited',
                        TerminalCloseCode.Ended,
                        message.exitCode,
                    );
                }
                return;
        }
    }

    private acceptViewer(ws: WebSocket, workerId: string, sessionId: string): void {
        this.track(ws);
        this.closeViewer(sessionId, 'replaced', TerminalCloseCode.Replaced);
        const viewer: Viewer = { socket: ws, workerId };
        this.viewers.set(sessionId, viewer);
        const idBytes = Buffer.from(sessionId, 'latin1');
        ws.on('message', (data, isBinary) => {
            if (this.viewers.get(sessionId) !== viewer) return;
            const channel = this.channels.get(workerId);
            if (channel === undefined) return;
            const bytes = bytesOf(data);
            if (isBinary) {
                if (bytes.length === 0 || bytes.length > MAX_TERMINAL_INPUT_BYTES) return;
                channel.socket.send(Buffer.concat([idBytes, bytes]), { binary: true });
                return;
            }
            let parsed;
            try {
                parsed = TerminalClientMessage.safeParse(JSON.parse(bytes.toString('utf8')));
            } catch {
                return;
            }
            if (!parsed.success) return;
            this.toWorker(channel, {
                type: 'resize',
                sessionId,
                cols: parsed.data.cols,
                rows: parsed.data.rows,
            });
        });
        ws.on('close', () => {
            if (this.viewers.get(sessionId) !== viewer) return;
            this.viewers.delete(sessionId);
            const channel = this.channels.get(workerId);
            if (channel) this.toWorker(channel, { type: 'detach', sessionId });
        });
        ws.on('error', () => undefined);
        const channel = this.channels.get(workerId);
        if (channel === undefined) {
            // The worker is away (restarting, or its network dropped): try again later.
            this.closeViewer(sessionId, 'workerGone', 1013);
            return;
        }
        this.status(ws, 'attached');
        this.toWorker(channel, { type: 'attach', sessionId });
    }

    /** Tells a viewer its state and closes it with `code`; it is no longer the session's viewer. */
    private closeViewer(
        sessionId: string,
        state: TerminalStreamState,
        code: number,
        exitCode: number | null = null,
    ): void {
        const viewer = this.viewers.get(sessionId);
        if (viewer === undefined) return;
        this.viewers.delete(sessionId);
        this.status(viewer.socket, state, exitCode);
        viewer.socket.close(code, state);
    }

    private status(
        ws: WebSocket,
        state: TerminalStreamState,
        exitCode: number | null = null,
    ): void {
        const message: TerminalServerMessage = { type: 'status', state, exitCode };
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    }

    private toWorker(channel: WorkerChannel, message: TerminalToWorker): void {
        if (channel.socket.readyState === channel.socket.OPEN) {
            channel.socket.send(JSON.stringify(message));
        }
    }

    private track(ws: WebSocket): void {
        this.alive.add(ws);
        ws.on('pong', () => this.alive.add(ws));
    }

    private ping(): void {
        for (const ws of this.wss.clients) {
            if (!this.alive.has(ws)) {
                ws.terminate();
                continue;
            }
            this.alive.delete(ws);
            ws.ping();
        }
    }
}
