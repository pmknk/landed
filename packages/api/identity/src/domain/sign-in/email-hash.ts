import type { EmailAddress } from '../user/email-address';

/**
 * The SHA-256 of the normalized email, in lower-case hex: what the sign-in throttle and
 * security events key an email by, so neither stores the email itself.
 */
export async function hashEmail(email: EmailAddress): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(email.value),
    );
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
        '',
    );
}
