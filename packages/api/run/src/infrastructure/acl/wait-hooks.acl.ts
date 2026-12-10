import { createHmac, timingSafeEqual } from 'node:crypto';
import type { GetWaitHookSecret } from '@landed/pipeline';
import type { WaitHookCheck, WaitHooks } from '../../domain/ports/wait-hooks';

/** The form of a signature: `sha256=` and 64 hex digits. */
const SIGNATURE = /^sha256=([0-9a-f]{64})$/i;

/**
 * Run's `WaitHooks` port on pipeline's public `GetWaitHookSecret`: a call's HMAC-SHA256 of its
 * body with the hook's secret, compared in constant time. The secret never leaves this check.
 */
export class WaitHooksAcl implements WaitHooks {
    constructor(private readonly getSecret: GetWaitHookSecret) {}

    async check(
        token: string,
        body: Uint8Array,
        signature: string | undefined,
    ): Promise<WaitHookCheck> {
        const hook = await this.getSecret.execute(token);
        if (hook === null) return { kind: 'unknown' };
        const given = SIGNATURE.exec(signature?.trim() ?? '')?.[1];
        if (given === undefined) return { kind: 'invalid' };
        const expected = createHmac('sha256', hook.secret).update(body).digest();
        const actual = Buffer.from(given, 'hex');
        if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
            return { kind: 'invalid' };
        }
        return { kind: 'valid', workspaceId: hook.workspaceId };
    }
}
