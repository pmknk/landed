import type { TerminalSession } from '@landed/contracts';
import { useAnnounce } from '@landed/web-shell';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { ExternalLink } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { relativeTime, useNow, workerPath } from '../../../entities/worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { useEndTerminal } from '../api/end-terminal.mutation';
import { StreamState, useTerminalStream } from '../lib/useTerminalStream';

/** The terminal's dark palette, whatever the app's theme: the design's terminal colours. */
const THEME = {
    background: '#0d0e10',
    foreground: '#e4e5e9',
    cursor: '#e4e5e9',
    cursorAccent: '#0d0e10',
    selectionBackground: '#3d48b880',
    black: '#1b1d21',
    brightBlack: '#80848c',
    red: '#f47067',
    green: '#3fb950',
    yellow: '#e3b341',
    blue: '#8b93ff',
    magenta: '#d2a8ff',
    cyan: '#76e3ea',
    white: '#c9ccd1',
    brightWhite: '#ffffff',
} as const;

/** The route of a terminal shown alone, in its own window. */
export const terminalWindowPath = (workerId: string, sessionId: string): string =>
    `/terminal/${encodeURIComponent(workerId)}/${encodeURIComponent(sessionId)}`;

export interface TerminalViewProps {
    readonly workspaceId: string;
    readonly workerId: string;
    readonly session: TerminalSession;
    /** Whether the bar offers "Open in a new window" (not in that window itself). */
    readonly showOpenWindow?: boolean;
    /** The session was ended from its bar. */
    readonly onEnded?: () => void;
}

/**
 * One terminal session: its bar (what runs, the folder, the branch, "Open in a new window",
 * "End session"), the screen (xterm.js, dark) and a status line. The screen is focused once the
 * session is attached; Ctrl+] moves focus out of it to the bar, since the terminal itself takes
 * Tab. Reattaching clears the screen and the worker replays its scrollback.
 */
export function TerminalView({
    workspaceId,
    workerId,
    session,
    showOpenWindow = true,
    onEnded,
}: TerminalViewProps) {
    const { t, i18n } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const now = useNow(30_000);
    const hintId = useId();
    const screenRef = useRef<HTMLDivElement>(null);
    const barRef = useRef<HTMLButtonElement>(null);
    const termRef = useRef<Terminal | null>(null);
    const end = useEndTerminal(workspaceId, workerId);

    const stream = useTerminalStream({
        path: `${workerPath(workspaceId, workerId)}/terminals/${encodeURIComponent(session.id)}/stream`,
        onBytes: (bytes) => termRef.current?.write(bytes),
        onAttached: () => {
            const term = termRef.current;
            if (!term) return;
            term.reset();
            stream.resize(term.cols, term.rows);
            term.focus();
        },
    });
    const streamRef = useRef(stream);
    streamRef.current = stream;

    useEffect(() => {
        const element = screenRef.current;
        if (!element) return undefined;
        const term = new Terminal({
            cursorBlink: true,
            fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
            fontSize: 12.5,
            lineHeight: 1.3,
            scrollback: 5000,
            theme: THEME,
        });
        const fit = new FitAddon();
        term.loadAddon(fit);
        term.open(element);
        termRef.current = term;
        term.attachCustomKeyEventHandler((event) => {
            if (event.type === 'keydown' && event.ctrlKey && event.key === ']') {
                barRef.current?.focus();
                return false;
            }
            return true;
        });
        const input = term.onData((data) => streamRef.current.send(data));
        const resized = term.onResize(({ cols, rows }) => streamRef.current.resize(cols, rows));
        const fitNow = () => {
            try {
                fit.fit();
            } catch {
                // Not laid out yet.
            }
        };
        fitNow();
        const observer = new ResizeObserver(fitNow);
        observer.observe(element);
        return () => {
            observer.disconnect();
            input.dispose();
            resized.dispose();
            term.dispose();
            termRef.current = null;
        };
    }, []);

    const stateText = (() => {
        switch (stream.state) {
            case StreamState.Attached:
                return t('terminal.started', {
                    label: session.label,
                    time: relativeTime(session.startedAt, now, i18n.language),
                });
            case StreamState.Exited:
                return stream.exitCode === null
                    ? t('terminal.state.exited')
                    : t('terminal.state.exitedCode', { code: stream.exitCode });
            default:
                return t(`terminal.state.${stream.state}`);
        }
    })();

    const endSession = () =>
        end.mutate(session.id, {
            onSuccess: () => {
                announce(t('terminal.ended'));
                onEnded?.();
            },
            onError: () => announce(t('terminal.endFailed')),
        });

    const over = stream.state === StreamState.Ended || stream.state === StreamState.Exited;

    return (
        <section
            aria-label={t('terminal.panelLabel', { label: session.label, folder: session.folder })}
            aria-describedby={hintId}
            className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0d0e10] text-[#e4e5e9]"
        >
            <div className="flex h-10 flex-none items-center gap-2.5 border-b border-[#23252a] ps-4 pe-2.5 text-[0.75rem] text-[#a8acb3]">
                <span className="font-mono text-[#e4e5e9]">{session.label}</span>
                <span className="min-w-0 truncate font-mono text-[#80848c]" title={session.folder}>
                    {session.folder}
                </span>
                {session.branch && (
                    <span className="inline-flex h-5 items-center rounded-[4px] bg-[#1b1d21] px-1.5 font-mono text-[#c9ccd1]">
                        {session.branch}
                    </span>
                )}
                <span className="ms-auto" />
                {showOpenWindow && (
                    <a
                        href={terminalWindowPath(workerId, session.id)}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t('terminal.openWindow')}
                        title={t('terminal.openWindow')}
                        className="inline-flex size-7 items-center justify-center rounded-[6px] text-[#a8acb3] hover:bg-[#1b1d21] hover:text-[#e4e5e9]"
                    >
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                    </a>
                )}
                <button
                    ref={barRef}
                    type="button"
                    onClick={endSession}
                    disabled={end.isPending || over}
                    className="h-7 rounded-[6px] border border-[#2c2f35] px-2.5 text-[0.75rem] text-[#c9ccd1] hover:bg-[#1b1d21] disabled:opacity-50"
                >
                    {t('terminal.end')}
                </button>
            </div>
            <div className="relative min-h-0 flex-1 px-4 py-3">
                <div ref={screenRef} className="h-full w-full" />
            </div>
            <div className="flex min-h-7 flex-none flex-wrap items-center gap-x-3 border-t border-[#23252a] px-3 py-1 text-[0.71875rem] text-[#80848c]">
                <span role="status">{stateText}</span>
                {stream.state === StreamState.Lost && (
                    <button
                        type="button"
                        onClick={stream.reconnect}
                        className="text-[#c9ccd1] underline underline-offset-2"
                    >
                        {t('terminal.reconnect')}
                    </button>
                )}
                {stream.state === StreamState.Replaced && (
                    <button
                        type="button"
                        onClick={stream.reconnect}
                        className="text-[#c9ccd1] underline underline-offset-2"
                    >
                        {t('terminal.showHere')}
                    </button>
                )}
                <span id={hintId} className="sr-only">
                    {t('terminal.leaveHint')}
                </span>
                <span className="ms-auto">{t('terminal.keepsRunning')}</span>
            </div>
        </section>
    );
}
