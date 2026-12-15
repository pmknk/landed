import { startTransition, useEffect, useRef, useState } from 'react';
import { RunLogPage, RunLogStreamEvent, type RunLogItem } from '@landed/contracts';
import { apiUrl, useApiClient } from '@landed/web-shell';
import { fetchRunLogPage, runLogPath } from '../api/run-log.api';

/** How the log keeps up: a server-sent stream, polling (when the stream fails), or not at all. */
export type RunLogLink = 'loading' | 'stream' | 'poll' | 'idle';

/** How often the log is read when the stream does not work, in milliseconds. */
const POLL_MS = 1_500;
/** Stream errors in a row after which the log is polled instead. */
const STREAM_FAILURES_BEFORE_POLL = 3;

export interface RunLog {
    readonly items: readonly RunLogItem[];
    readonly link: RunLogLink;
    /** Whether the log was read once to its end. */
    readonly loaded: boolean;
}

/**
 * A ticket's run log, live: every page from the start, then the stream of new entries
 * (`EventSource` with the session cookie; it resumes from its last event id), or polling every
 * 1.5 s with `?after=<cursor>` when the stream fails. With `live` false (the ticket is over) it
 * reads to the end once and stops.
 */
export function useRunLog(
    workspaceId: string,
    projectId: string,
    number: number,
    live: boolean,
): RunLog {
    const api = useApiClient();
    const [items, setItems] = useState<RunLogItem[]>([]);
    const [link, setLink] = useState<RunLogLink>('loading');
    const [loaded, setLoaded] = useState(false);
    const cursor = useRef(0);
    const path = runLogPath(workspaceId, projectId, number);

    useEffect(() => {
        let stopped = false;
        let source: EventSource | null = null;
        let timer: number | undefined;
        const controller = new AbortController();
        const add = (page: RunLogPage) => {
            if (page.cursor <= cursor.current) return;
            const after = cursor.current;
            cursor.current = page.cursor;
            const fresh = page.items.filter((item) => item.id > after);
            // A transition: drawing a long log does not hold the page, and pages that come
            // while it is drawn are drawn together.
            if (fresh.length > 0)
                startTransition(() => setItems((previous) => [...previous, ...fresh]));
        };
        const readToEnd = async () => {
            for (;;) {
                const page = await fetchRunLogPage(api, path, cursor.current, controller.signal);
                if (stopped) return;
                add(page);
                if (!page.more) return;
            }
        };
        const poll = () => {
            setLink('poll');
            const tick = async () => {
                try {
                    await readToEnd();
                } catch {
                    // The next tick tries again.
                }
                if (!stopped) timer = window.setTimeout(() => void tick(), POLL_MS);
            };
            timer = window.setTimeout(() => void tick(), POLL_MS);
        };
        const stream = () => {
            if (typeof EventSource === 'undefined') {
                poll();
                return;
            }
            let failures = 0;
            source = new EventSource(apiUrl(`${path}/stream?after=${cursor.current}`), {
                withCredentials: true,
            });
            source.addEventListener('open', () => {
                failures = 0;
                setLink('stream');
            });
            source.addEventListener(RunLogStreamEvent.Entries, (event) => {
                failures = 0;
                const page = RunLogPage.safeParse(JSON.parse((event as MessageEvent<string>).data));
                if (page.success) add(page.data);
            });
            source.addEventListener('error', () => {
                failures += 1;
                if (failures < STREAM_FAILURES_BEFORE_POLL || stopped) return;
                source?.close();
                source = null;
                poll();
            });
        };
        void (async () => {
            try {
                await readToEnd();
            } catch {
                // Polling or the stream reads it again.
            }
            if (stopped) return;
            // A transition too, so "loaded" is drawn with the pages read before it (React draws
            // pending transitions together): the rows the log opened with count as old, not new.
            startTransition(() => setLoaded(true));
            if (live) stream();
            else setLink('idle');
        })();
        return () => {
            stopped = true;
            controller.abort();
            source?.close();
            if (timer !== undefined) window.clearTimeout(timer);
        };
    }, [api, path, live]);

    return { items, link, loaded };
}
