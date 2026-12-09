import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { PasswordTooLong } from '../../domain/identity.errors';
import {
    CURRENT_PASSWORD_HASH_PARAMETERS,
    CURRENT_PASSWORD_HASH_VERSION,
    PASSWORD_HASH_ALGORITHM,
    PasswordHash,
    type PasswordHashParameters,
} from '../../domain/user/password-hash';
import { MAX_PASSWORD_BYTES, type PasswordHasher } from '../../domain/ports/password-hasher';
import { ConcurrencyLimit } from './concurrency-limit';

const SALT_BYTES = 16;
/** At most this many hashes or verifies run at once. */
const MAX_CONCURRENT_OPERATIONS = 4;

export interface Argon2idPasswordHasherOptions {
    /** Overrides the current parameters, e.g. to make an older hash in a test. */
    parameters?: Partial<PasswordHashParameters>;
    /** Makes the random salt of each new hash; `randomBytes` unless given. */
    generateSalt?: (length: number) => Uint8Array;
}

function unpaddedBase64(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64').replace(/=+$/, '');
}

function toPhc(parameters: PasswordHashParameters, salt: Uint8Array, tag: Uint8Array): string {
    const { memory, passes, parallelism } = parameters;
    return (
        `$${PASSWORD_HASH_ALGORITHM}$v=${CURRENT_PASSWORD_HASH_VERSION}$m=${memory},t=${passes},p=${parallelism}` +
        `$${unpaddedBase64(salt)}$${unpaddedBase64(tag)}`
    );
}

/** The parameters a stored hash was made with, to derive its tag again. */
function parametersOf(hash: PasswordHash): PasswordHashParameters {
    return {
        memory: hash.memory,
        passes: hash.passes,
        parallelism: hash.parallelism,
        tagLength: hash.tag.length,
    };
}

function parseOrNothing(stored: PasswordHash | string): PasswordHash | undefined {
    if (stored instanceof PasswordHash) {
        return stored;
    }
    try {
        return PasswordHash.parse(stored);
    } catch {
        return undefined;
    }
}

/** The password as UTF-8 bytes, exactly as given; refused when it is too long. */
function passwordBytes(password: string): Buffer {
    const message = Buffer.from(password, 'utf8');
    if (message.length > MAX_PASSWORD_BYTES) {
        throw new PasswordTooLong();
    }
    return message;
}

/** Hashes passwords with Argon2id from `node:crypto`. */
export class Argon2idPasswordHasher implements PasswordHasher {
    private readonly parameters: PasswordHashParameters;
    private readonly generateSalt: (length: number) => Uint8Array;
    private readonly limit = new ConcurrencyLimit(MAX_CONCURRENT_OPERATIONS);
    // A random salt and tag that no password derives: verifying against it costs as much
    // as verifying a real hash and always fails.
    private readonly dummy: PasswordHash;

    constructor(options: Argon2idPasswordHasherOptions = {}) {
        this.parameters = { ...CURRENT_PASSWORD_HASH_PARAMETERS, ...options.parameters };
        this.generateSalt = options.generateSalt ?? randomBytes;
        this.dummy = PasswordHash.parse(
            toPhc(this.parameters, randomBytes(SALT_BYTES), randomBytes(this.parameters.tagLength)),
        );
    }

    async hash(password: string): Promise<PasswordHash> {
        const message = passwordBytes(password);
        const salt = this.generateSalt(SALT_BYTES);
        const tag = await this.derive(message, salt, this.parameters);
        return PasswordHash.parse(toPhc(this.parameters, salt, tag));
    }

    async verify(password: string, stored: PasswordHash | string): Promise<boolean> {
        const message = passwordBytes(password);
        const hash = parseOrNothing(stored);
        if (hash === undefined) {
            return false;
        }
        // `PasswordHash` admits only parameters Argon2 accepts, so a derive should not fail;
        // if it does, the stored hash is unusable and, as the port promises, does not verify.
        return this.matches(message, hash).catch(() => false);
    }

    async verifyDummy(password: string): Promise<false> {
        await this.matches(passwordBytes(password), this.dummy);
        return false;
    }

    private async matches(message: Buffer, hash: PasswordHash): Promise<boolean> {
        const tag = await this.derive(message, hash.salt, parametersOf(hash));
        return timingSafeEqual(tag, hash.tag);
    }

    private derive(
        message: Buffer,
        salt: Uint8Array,
        parameters: PasswordHashParameters,
    ): Promise<Buffer> {
        return this.limit.run(
            () =>
                new Promise<Buffer>((resolve, reject) => {
                    argon2(
                        PASSWORD_HASH_ALGORITHM,
                        { message, nonce: salt, ...parameters },
                        (error, tag) => (error === null ? resolve(tag) : reject(error)),
                    );
                }),
        );
    }
}
