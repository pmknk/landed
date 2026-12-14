import type { DesktopInfo, LocalWorker } from '@landed/contracts';
import { useDesktopBridge, useDesktopEvents } from '@landed/web-shell';
import { useCallback, useEffect, useState } from 'react';

/**
 * The workers Landed Desktop runs on this computer, kept live by the app's events; undefined
 * until read, and always undefined in a browser.
 */
export function useLocalWorkers(): {
    readonly workers: readonly LocalWorker[] | undefined;
    readonly refresh: () => void;
} {
    const bridge = useDesktopBridge();
    const [workers, setWorkers] = useState<readonly LocalWorker[] | undefined>();
    const refresh = useCallback(() => {
        void bridge?.workers.list().then(setWorkers);
    }, [bridge]);
    useEffect(refresh, [refresh]);
    useDesktopEvents((event) => {
        if (event.type === 'workers') setWorkers(event.workers);
    });
    return { workers, refresh };
}

/** What Landed Desktop knows about this computer, kept live; undefined until read. */
export function useDesktopInfo(): DesktopInfo | undefined {
    const bridge = useDesktopBridge();
    const [info, setInfo] = useState<DesktopInfo | undefined>();
    useEffect(() => {
        if (bridge === null) return;
        let live = true;
        void bridge.info().then((read) => {
            if (live) setInfo(read);
        });
        return () => {
            live = false;
        };
    }, [bridge]);
    useDesktopEvents((event) => {
        if (event.type === 'info') setInfo(event.info);
    });
    return info;
}

/** The ids of the workspace's workers that run on this computer. */
export function localWorkerIds(workers: readonly LocalWorker[] | undefined): ReadonlySet<string> {
    return new Set((workers ?? []).flatMap((worker) => (worker.workerId ? [worker.workerId] : [])));
}
