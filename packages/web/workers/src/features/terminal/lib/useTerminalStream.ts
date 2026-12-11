import { TerminalCloseCode, TerminalServerMessage } from '@landed/contracts';
import { apiUrl } from '@landed/web-shell';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Where the browser's socket to a terminal session is. */
export const StreamState = {
    Connecting: 'connecting',
    Attached: 'attached',
    Reconnecting: 'reconnecting',
    /** Gave up reconnecting; "Reconnect" tries again. */
    Lost: 'lost',
    Ended: 'ended',
    Exited: 'exited',
    Replaced: 'replaced',
} as const;
export type StreamState = (typeof StreamState)[keyof typeof StreamState];

/** The waits between reconnects; the last repeats until `MAX_ATTEMPTS`. */
const BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000];
const MAX_ATTEMPTS = 12;

const FINAL_CLOSE_CODES: ReadonlySet<number> = new Set(Object.values(TerminalCloseCode));

/** `ws(s)://<this origin>/api…`: the web app's own origin, as the API's Origin check wants. */
export function terminalSocketUrl(path: string): string {
    const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${scheme}://${window.location.host}${apiUrl(path)}`;
}

export interface TerminalStreamOptions {
    /** `/workspaces/:workspaceId/workers/:workerId/terminals/:sessionId/stream`. */
    readonly path: string;
    /** Output bytes, written to the screen as they come. */
    readonly onBytes: (bytes: Uint8Array) => void;
    /** The session is attached: its scrollback follows, so the screen is cleared first. */
    readonly onAttached: () => void;
}

export interface TerminalStream {
    readonly state: StreamState;
    readonly exitCode: number | null;
    /** Sends typed keys (or a paste). */
    readonly send: (data: string) => void;
    readonly resize: (cols: number, rows: number) => void;
    /** Connects again after `Lost` or `Replaced`. */
    readonly reconnect: () => void;
}

/**
 * The browser's WebSocket to one terminal session, reconnecting with a growing wait while the
 * API or the worker is away (the session keeps running on the worker for 30 minutes). It stops
 * for good when the session ended, its program exited or it was opened in another window.
 * Binary frames are bytes; text frames are JSON control.
 */
export function useTerminalStream({
    path,
    onBytes,
    onAttached,
}: TerminalStreamOptions): TerminalStream {
    const [state, setState] = useState<StreamState>(StreamState.Connecting);
    const [exitCode, setExitCode] = useState<number | null>(null);
    const [generation, setGeneration] = useState(0);
    const socketRef = useRef<WebSocket | null>(null);
    const handlers = useRef({ onBytes, onAttached });
    handlers.current = { onBytes, onAttached };

    useEffect(() => {
        let disposed = false;
        let attempts = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let final = false;

        const connect = () => {
            const socket = new WebSocket(terminalSocketUrl(path));
            socket.binaryType = 'arraybuffer';
            socketRef.current = socket;
            socket.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
                if (typeof event.data !== 'string') {
                    handlers.current.onBytes(new Uint8Array(event.data));
                    return;
                }
                let parsed;
                try {
                    parsed = TerminalServerMessage.safeParse(JSON.parse(event.data));
                } catch {
                    return;
                }
                if (!parsed.success) return;
                switch (parsed.data.state) {
                    case 'attached':
                        attempts = 0;
                        setState(StreamState.Attached);
                        handlers.current.onAttached();
                        return;
                    case 'exited':
                        final = true;
                        setExitCode(parsed.data.exitCode);
                        setState(StreamState.Exited);
                        return;
                    case 'ended':
                        final = true;
                        setState(StreamState.Ended);
                        return;
                    case 'replaced':
                        final = true;
                        setState(StreamState.Replaced);
                        return;
                    case 'workerGone':
                        setState(StreamState.Reconnecting);
                        return;
                }
            };
            socket.onclose = (event) => {
                if (socketRef.current === socket) socketRef.current = null;
                if (disposed || final) return;
                if (FINAL_CLOSE_CODES.has(event.code)) {
                    setState(
                        event.code === TerminalCloseCode.Replaced
                            ? StreamState.Replaced
                            : StreamState.Ended,
                    );
                    return;
                }
                attempts += 1;
                if (attempts > MAX_ATTEMPTS) {
                    setState(StreamState.Lost);
                    return;
                }
                setState(StreamState.Reconnecting);
                const wait = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
                timer = setTimeout(connect, wait);
            };
        };

        setState(StreamState.Connecting);
        setExitCode(null);
        connect();
        return () => {
            disposed = true;
            if (timer) clearTimeout(timer);
            socketRef.current?.close(1000, 'left');
            socketRef.current = null;
        };
    }, [path, generation]);

    const send = useCallback((data: string) => {
        const socket = socketRef.current;
        if (socket?.readyState === WebSocket.OPEN) socket.send(new TextEncoder().encode(data));
    }, []);

    const resize = useCallback((cols: number, rows: number) => {
        const socket = socketRef.current;
        if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'resize', cols, rows }));
        }
    }, []);

    const reconnect = useCallback(() => setGeneration((value) => value + 1), []);

    return { state, exitCode, send, resize, reconnect };
}
