import { randomBytes } from 'node:crypto';
import type { WaitHookSecrets } from '../../domain/ports/wait-hooks';

/** A webhook's token (24 random bytes, base64url) and secret (32 random bytes, hex). */
export class CryptoWaitHookSecrets implements WaitHookSecrets {
    newHook(): { token: string; secret: string } {
        return {
            token: randomBytes(24).toString('base64url'),
            secret: randomBytes(32).toString('hex'),
        };
    }
}
