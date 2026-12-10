import { WorkerStatus } from '@landed/contracts';

/** Each status's dot: online green, waiting amber, offline muted. */
const DOT: Record<WorkerStatus, string> = {
    [WorkerStatus.enum.online]: 'bg-ok',
    [WorkerStatus.enum.waiting]: 'bg-warn',
    [WorkerStatus.enum.offline]: 'bg-faint',
};

/** A worker's status as a 7px dot. Decorative: the status is always in words beside it. */
export function WorkerDot({ status }: { readonly status: WorkerStatus }) {
    return (
        <span
            aria-hidden="true"
            className={`size-[0.4375rem] shrink-0 rounded-full ${DOT[status]}`}
        />
    );
}
