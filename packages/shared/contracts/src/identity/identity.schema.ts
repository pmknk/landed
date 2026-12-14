import { z } from 'zod';
import { WorkspaceMembership } from '../workspace/workspace.schema';

// Sign-in and sign-up contracts shared by the web app and the API. Schemas set no messages: every
// refusal is identified by its zod issue code, path and params (ADR 0007).

// The longest address SMTP can carry (RFC 5321). Length is checked after trimming and
// before the format, so each refusal reports exactly one issue.
const MAX_EMAIL_LENGTH = 254;

export const EmailAddress = z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(MAX_EMAIL_LENGTH)
    .pipe(z.email());
export type EmailAddress = z.infer<typeof EmailAddress>;

// Counted in UTF-8 bytes, not characters.
const MAX_PASSWORD_BYTES = 1024;

// The first code points that take two, three and four bytes in UTF-8.
const UTF8_LONGER_SEQUENCE_STARTS = [0x80, 0x800, 0x10000];

// Counted by hand because `src/` targets plain ES2022, without the DOM's or Node's
// `TextEncoder`. A lone surrogate counts as three bytes, as `TextEncoder` encodes it.
function utf8ByteLength(text: string): number {
    let bytes = 0;
    for (const character of text) {
        const codePoint = character.codePointAt(0) ?? 0;
        bytes += 1 + UTF8_LONGER_SEQUENCE_STARTS.filter((start) => codePoint >= start).length;
    }
    return bytes;
}

// Checked exactly as typed: never trimmed or normalized, and no strength rules.
export const Password = z
    .string()
    .min(1)
    .check((ctx) => {
        if (utf8ByteLength(ctx.value) > MAX_PASSWORD_BYTES) {
            ctx.issues.push({
                code: 'too_big',
                origin: 'string',
                maximum: MAX_PASSWORD_BYTES,
                inclusive: true,
                input: ctx.value,
            });
        }
    });

export const SignInWithPasswordInput = z.object({
    email: EmailAddress,
    password: Password,
});
export type SignInWithPasswordInput = z.infer<typeof SignInWithPasswordInput>;

/** The shortest password a new account may have; sign-in checks no length. */
export const MIN_NEW_PASSWORD_LENGTH = 10;
/** The longest display name, counted after trimming. */
export const MAX_USER_NAME_LENGTH = 100;

export const UserName = z.string().trim().min(1).max(MAX_USER_NAME_LENGTH);

/** `POST /api/auth/sign-up`: creates the account and signs it in at once. */
export const SignUpInput = z.object({
    name: UserName,
    email: EmailAddress,
    password: Password.check((ctx) => {
        if ([...ctx.value].length < MIN_NEW_PASSWORD_LENGTH) {
            ctx.issues.push({
                code: 'too_small',
                origin: 'string',
                minimum: MIN_NEW_PASSWORD_LENGTH,
                inclusive: true,
                input: ctx.value,
            });
        }
    }),
});
export type SignUpInput = z.infer<typeof SignUpInput>;

// A path the browser resolves on our own origin: one leading slash, and no backslash or
// control character that a browser may turn into `//` (another origin).
function isSameOriginPath(path: string): boolean {
    return (
        path.startsWith('/') &&
        !path.startsWith('//') &&
        !path.includes('\\') &&
        !/\p{Cc}/u.test(path)
    );
}

// Both the raw and the decoded value must pass, so percent-encoded slashes, backslashes
// and control characters are refused too; malformed encoding is refused outright.
function isSafeReturnPath(value: unknown): value is string {
    if (typeof value !== 'string') {
        return false;
    }
    let decoded: string;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        return false;
    }
    return isSameOriginPath(value) && isSameOriginPath(decoded);
}

// Never fails: anything unsafe becomes `undefined`, so callers simply ignore it (R9).
export const SafeReturnPath = z
    .unknown()
    .transform((value) => (isSafeReturnPath(value) ? value : undefined));
export type SafeReturnPath = z.infer<typeof SafeReturnPath>;

export const AuthErrorCode = z.enum([
    'InvalidCredentials',
    'EmailTaken',
    'SignUpClosed',
    'SignInThrottled',
    'SessionExpired',
]);
export type AuthErrorCode = z.infer<typeof AuthErrorCode>;

export const AuthConfig = z.object({
    /** Whether new accounts may be created (`LANDED_SIGNUP`, on unless `off`). */
    signup: z.boolean(),
});
export type AuthConfig = z.infer<typeof AuthConfig>;

export const UserId = z.uuid();
export type UserId = z.infer<typeof UserId>;

export const CurrentSession = z.object({
    user: z.object({
        id: UserId,
        email: EmailAddress,
        name: z.string(),
    }),
    memberships: z.array(WorkspaceMembership),
});
export type CurrentSession = z.infer<typeof CurrentSession>;

/**
 * `POST /api/desktop/session` (Landed Desktop only): the local Owner's email. The route exists
 * only when the desktop app started the API, and answers only the app itself (loopback and its
 * per-launch secret).
 */
export const DesktopSessionInput = z.object({ email: EmailAddress });
export type DesktopSessionInput = z.infer<typeof DesktopSessionInput>;

/** The `200` of `POST /api/desktop/session`: a session token the app puts in its own window. */
export const DesktopSession = z.object({
    token: z.string().min(1),
    /** ISO 8601: the session's absolute expiry. */
    expiresAt: z.iso.datetime(),
});
export type DesktopSession = z.infer<typeof DesktopSession>;
