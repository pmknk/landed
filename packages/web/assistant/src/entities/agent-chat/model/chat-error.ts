import { ApiError } from '@landed/web-shell';

/** The API's refusals a chat explains in words; anything else is "not sent". */
export const CHAT_FAILURES = [
    'WorkerOffline',
    'ChatBusy',
    'ChatTooLong',
    'ChatSpendLimitReached',
    'ChatAgentNotFound',
    'ChatNotWaiting',
    'NoWorkerOnline',
    'RepositoryNotOnWorker',
    'ChatMemoryNameTaken',
    'ChatMcpServerUnknown',
    'ChatMcpServerNotEnabled',
    'ChatMcpServerNeedsAdmin',
] as const;
export type ChatFailure = (typeof CHAT_FAILURES)[number] | 'failed';

/** Which of the known refusals an error is; `failed` for any other. */
export function chatFailureOf(error: unknown): ChatFailure {
    const code = error instanceof ApiError ? error.code : undefined;
    return CHAT_FAILURES.find((known) => known === code) ?? 'failed';
}
