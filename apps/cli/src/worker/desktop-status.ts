import type { WorkerJob } from '@landed/contracts';

// When Landed Desktop starts a worker it opens an IPC channel to it (Node's `process.send`), and
// the worker tells it which job it is on, so the desktop app shows the job and asks before it
// quits while one runs. Started any other way there is no channel and this does nothing. Only
// the job's kind, ticket key and block title go out, never inputs or secrets.

/** What the worker tells Landed Desktop. */
export type DesktopStatus =
    | { readonly type: 'landed-worker-status'; readonly state: 'idle' }
    | {
          readonly type: 'landed-worker-status';
          readonly state: 'busy';
          readonly job: {
              readonly id: string;
              readonly kind: string;
              readonly key: string;
              readonly title: string;
          };
      };

function send(status: DesktopStatus): void {
    if (typeof process.send !== 'function' || !process.connected) return;
    try {
        process.send(status);
    } catch {
        // The desktop app went away; the worker carries on.
    }
}

/** Tells Landed Desktop the worker took `job`. */
export function reportBusy(job: WorkerJob): void {
    send({
        type: 'landed-worker-status',
        state: 'busy',
        job: { id: job.id, kind: job.kind, key: job.ticket.key, title: job.node.title },
    });
}

/** Tells Landed Desktop the worker waits for a job. */
export function reportIdle(): void {
    send({ type: 'landed-worker-status', state: 'idle' });
}

/**
 * Stops the worker (as SIGTERM would) when Landed Desktop asks it to over the channel, or when
 * the app goes away, so no worker outlives it. On Windows this is how it stops gracefully.
 */
export function stopWithDesktop(stopWorker: () => void): void {
    if (typeof process.send !== 'function') return;
    process.on('message', (message: unknown) => {
        if (
            typeof message === 'object' &&
            message !== null &&
            (message as { type?: unknown }).type === 'landed-worker-stop'
        ) {
            stopWorker();
        }
    });
    process.once('disconnect', stopWorker);
}

/** Closes the channel, so the worker's process can exit once it stopped. */
export function closeDesktopChannel(): void {
    if (typeof process.disconnect === 'function' && process.connected) process.disconnect();
}
