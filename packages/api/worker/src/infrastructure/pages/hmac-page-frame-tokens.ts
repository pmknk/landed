import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { PageFrameTokens } from '../../domain/ports/page-store';

/**
 * Frame addresses signed with HMAC-SHA256: `<pageId>.<version>.<expires ms>.<signature>`. The
 * key is made when the API starts (or given), so an address works at most until it expires or
 * the API restarts; the frame asks for a new one then. An address serves one page version's
 * files only, never anything of the person who opened it.
 */
export class HmacPageFrameTokens implements PageFrameTokens {
    private readonly key: Buffer;

    constructor(key?: string) {
        this.key = key ? Buffer.from(key, 'utf8') : randomBytes(32);
    }

    private signature(payload: string): string {
        return createHmac('sha256', this.key).update(payload).digest('base64url');
    }

    sign(pageId: string, version: number, expiresAt: Date): string {
        const payload = `${pageId}.${version}.${expiresAt.getTime()}`;
        return `${payload}.${this.signature(payload)}`;
    }

    verify(token: string, now: Date): { pageId: string; version: number } | null {
        const parts = token.split('.');
        if (parts.length !== 4) return null;
        const [pageId, version, expires, signature] = parts as [string, string, string, string];
        const expected = Buffer.from(this.signature(`${pageId}.${version}.${expires}`));
        const given = Buffer.from(signature);
        if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
        if (Number(expires) < now.getTime()) return null;
        const number = Number(version);
        return Number.isInteger(number) && number > 0 ? { pageId, version: number } : null;
    }
}
