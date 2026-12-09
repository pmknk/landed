import { createHash, randomBytes } from 'node:crypto';
import type { SessionTokens } from '../../domain/ports/session-tokens';

// 256 random bits, twice the 128 bits a session token needs at least.
const TOKEN_BYTES = 32;

/** Session tokens from `node:crypto`: random bytes in base64url, stored as their SHA-256. */
export class CryptoSessionTokens implements SessionTokens {
    issue(): string {
        return randomBytes(TOKEN_BYTES).toString('base64url');
    }

    hash(token: string): string {
        return createHash('sha256').update(token, 'utf8').digest('hex');
    }
}
