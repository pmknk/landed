import { MAX_WORKER_NAME_LENGTH } from '@landed/contracts';
import type { TFunction } from 'i18next';

/** The names a new worker starts with, in the `workers` namespace, by the browser's platform. */
const WorkerNameKey = {
    Mac: 'workerName.mac',
    Windows: 'workerName.windows',
    Linux: 'workerName.linux',
    Fallback: 'workerName.fallback',
} as const;
type WorkerNameKey = (typeof WorkerNameKey)[keyof typeof WorkerNameKey];

/** What the browser tells about its platform: User-Agent Client Hints first, else the old field. */
export interface PlatformSource {
    readonly userAgentData?: { readonly platform?: string };
    readonly platform?: string;
}

/** Platform words and the name each leads to; the first that matches wins. */
const PLATFORM_NAMES: readonly (readonly [RegExp, WorkerNameKey])[] = [
    [/^mac/i, WorkerNameKey.Mac],
    [/^win/i, WorkerNameKey.Windows],
    // Android reports Linux too, and is no machine a worker runs on.
    [/^(?!.*android).*linux/i, WorkerNameKey.Linux],
];

/**
 * The name a new worker starts with, from the platform the browser runs on (the machine the
 * person most likely starts the worker on): "My Mac", "My PC", "My Linux machine", else "My
 * worker". `t` is the `workers` namespace's. Always a valid worker name.
 */
export function suggestWorkerName(source: PlatformSource, t: TFunction): string {
    const platform = source.userAgentData?.platform || source.platform || '';
    const [, key = WorkerNameKey.Fallback] =
        PLATFORM_NAMES.find(([pattern]) => pattern.test(platform)) ?? [];
    return t(key).slice(0, MAX_WORKER_NAME_LENGTH).trim();
}
