import { createHash, randomBytes } from 'node:crypto';
import type { WorkerTokens } from '../../domain/ports/worker-tokens';

/** What every worker token starts with, so a leaked one is recognisable (`WorkerToken`). */
const TOKEN_PREFIX = 'landed_wk_';
// 256 random bits: 43 base64url characters.
const TOKEN_BYTES = 32;

/**
 * Worker tokens from `node:crypto`, as identity's session tokens: random bytes in base64url
 * (after the `landed_wk_` prefix), stored as their SHA-256.
 */
export class CryptoWorkerTokens implements WorkerTokens {
    issue(): string {
        return `${TOKEN_PREFIX}${randomBytes(TOKEN_BYTES).toString('base64url')}`;
    }

    hash(token: string): string {
        return createHash('sha256').update(token, 'utf8').digest('hex');
    }
}
