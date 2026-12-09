import { InvalidPasswordHash } from '../identity.errors';

/** The Argon2id cost parameters and tag length of a password hash. */
export interface PasswordHashParameters {
    /** Memory in KiB (`m`). */
    readonly memory: number;
    /** Number of passes over the memory (`t`). */
    readonly passes: number;
    /** Number of lanes (`p`). */
    readonly parallelism: number;
    /** Length of the tag in bytes. */
    readonly tagLength: number;
}

/** The parameters new hashes are made with; a hash made with others needs a rehash. */
export const CURRENT_PASSWORD_HASH_PARAMETERS: PasswordHashParameters = {
    memory: 19456,
    passes: 2,
    parallelism: 1,
    tagLength: 32,
};

/** The only algorithm a password hash may use. */
export const PASSWORD_HASH_ALGORITHM = 'argon2id';

/** Argon2 version 0x13: the only one `node:crypto` computes, so the only one a hash may have. */
export const CURRENT_PASSWORD_HASH_VERSION = 19;

/**
 * What a stored hash may hold. The minimums are Argon2's own (RFC 9106: an 8-byte
 * salt, a 4-byte tag, 8 KiB of memory per lane); the maximums cap the cost, so a stored
 * value cannot make one verify take unbounded memory or time. Anything outside is refused
 * like any other malformed hash.
 */
export const PASSWORD_HASH_LIMITS = {
    minSaltBytes: 8,
    maxSaltBytes: 64,
    minTagBytes: 4,
    maxTagBytes: 64,
    /** KiB per lane. */
    minMemoryPerLane: 8,
    /** KiB: 64 MiB. */
    maxMemory: 65_536,
    maxPasses: 10,
    maxParallelism: 8,
} as const;

// `$argon2id$v=19$m=<m>,t=<t>,p=<p>$<salt>$<tag>`: every cost parameter a positive decimal
// of at most 10 digits (checked against the limits after parsing), salt and tag in unpadded
// standard base64. Without the `m` flag, `$` matches only at the very end, so a trailing
// newline is refused.
const ARGON2ID_PHC =
    /^\$argon2id\$v=19\$m=([1-9]\d{0,9}),t=([1-9]\d{0,9}),p=([1-9]\d{0,9})\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// Decodes unpadded base64 by hand: `src/domain` has no `Buffer` or `atob`. The PHC regex
// has already checked the alphabet; a length of 4n + 1 characters encodes no whole byte.
function decodeUnpaddedBase64(text: string): Uint8Array {
    if (text.length % 4 === 1) {
        throw new InvalidPasswordHash();
    }
    const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
    let pending = 0;
    let pendingBits = 0;
    let written = 0;
    for (const character of text) {
        pending = ((pending << 6) | BASE64_ALPHABET.indexOf(character)) & 0xffff;
        pendingBits += 6;
        if (pendingBits >= 8) {
            pendingBits -= 8;
            bytes[written] = (pending >> pendingBits) & 0xff;
            written += 1;
        }
    }
    return bytes;
}

/** Whether the parsed parameters are ones Argon2 accepts and within the caps. */
function withinLimits(
    memory: number,
    passes: number,
    parallelism: number,
    salt: Uint8Array,
    tag: Uint8Array,
): boolean {
    const limits = PASSWORD_HASH_LIMITS;
    return (
        salt.length >= limits.minSaltBytes &&
        salt.length <= limits.maxSaltBytes &&
        tag.length >= limits.minTagBytes &&
        tag.length <= limits.maxTagBytes &&
        parallelism <= limits.maxParallelism &&
        passes <= limits.maxPasses &&
        memory >= limits.minMemoryPerLane * parallelism &&
        memory <= limits.maxMemory
    );
}

/** A stored Argon2id password hash in PHC string format. */
export class PasswordHash {
    readonly algorithm = PASSWORD_HASH_ALGORITHM;
    /** Always the current version: no other one parses. */
    readonly version = CURRENT_PASSWORD_HASH_VERSION;

    private constructor(
        private readonly phc: string,
        readonly memory: number,
        readonly passes: number,
        readonly parallelism: number,
        private readonly saltBytes: Uint8Array,
        private readonly tagBytes: Uint8Array,
    ) {}

    /**
     * Reads an Argon2id v=19 PHC string whose parameters are within `PASSWORD_HASH_LIMITS`;
     * anything else throws `InvalidPasswordHash`.
     */
    static parse(phc: string): PasswordHash {
        const match = ARGON2ID_PHC.exec(phc);
        if (match === null) {
            throw new InvalidPasswordHash();
        }
        const [, memory, passes, parallelism, salt, tag] = match;
        const hash = new PasswordHash(
            phc,
            Number(memory),
            Number(passes),
            Number(parallelism),
            decodeUnpaddedBase64(salt),
            decodeUnpaddedBase64(tag),
        );
        if (
            !withinLimits(hash.memory, hash.passes, hash.parallelism, hash.saltBytes, hash.tagBytes)
        ) {
            throw new InvalidPasswordHash();
        }
        return hash;
    }

    /** A copy of the salt, so a caller cannot change what a verify derives from. */
    get salt(): Uint8Array {
        return this.saltBytes.slice();
    }

    /** A copy of the tag, so a caller cannot change what a verify compares with. */
    get tag(): Uint8Array {
        return this.tagBytes.slice();
    }

    /** Whether this hash was made with anything but the current parameters. */
    needsRehash(): boolean {
        const current = CURRENT_PASSWORD_HASH_PARAMETERS;
        return (
            this.memory !== current.memory ||
            this.passes !== current.passes ||
            this.parallelism !== current.parallelism ||
            this.tagBytes.length !== current.tagLength
        );
    }

    /** The PHC string this hash was parsed from, unchanged. */
    toString(): string {
        return this.phc;
    }
}
