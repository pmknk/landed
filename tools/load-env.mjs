// Loads `.env` from the current directory (the repository root, where npm runs its scripts)
// into `process.env` before a tool runs: `node --import ./tools/load-env.mjs tools/<tool>.mjs`.
// It reads `.env` the way Nx does for `nx serve` (dotenv with dotenv-expand), so one `.env`
// serves both:
// - a variable already set in the environment wins over `.env`;
// - `${NAME}` and `${NAME:-default}` in a value are replaced by NAME from the environment or
//   from anywhere in `.env`, or by the default (empty when there is none), so
//   `LANDED_DATABASE_URL=postgres://…:${LANDED_POSTGRES_PORT}/landed` follows the port set once in `.env`.
// A missing `.env` is not an error: a deployment sets its variables in the environment.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { parseEnv } from 'node:util';

const REFERENCE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

/** `value` with every `${NAME}` and `${NAME:-default}` replaced through `lookup(NAME)`. */
export function expandValue(value, lookup) {
    return value.replace(REFERENCE, (_reference, name, fallback) => {
        const found = lookup(name);
        return found !== undefined && found !== '' ? found : (fallback ?? '');
    });
}

/**
 * Sets each variable of the `.env` text `source` that `env` does not have yet, its references
 * expanded from `env` first, then from the rest of `source`. `parseEnv` does not keep the
 * file's order, so a reference may name a line below it; a reference cycle expands to empty.
 */
export function applyDotEnv(source, env) {
    const parsed = parseEnv(source);
    const fromEnvironment = new Set(Object.keys(parsed).filter((name) => env[name] !== undefined));
    const resolved = new Map();

    const resolve = (name, seen) => {
        if (env[name] !== undefined && (fromEnvironment.has(name) || !(name in parsed))) {
            return env[name];
        }
        if (!(name in parsed)) return undefined;
        if (resolved.has(name)) return resolved.get(name);
        if (seen.has(name)) return '';
        const value = expandValue(parsed[name], (reference) =>
            resolve(reference, new Set([...seen, name])),
        );
        resolved.set(name, value);
        return value;
    };

    for (const name of Object.keys(parsed)) {
        if (fromEnvironment.has(name)) continue;
        env[name] = resolve(name, new Set());
    }
}

function readDotEnv(path) {
    try {
        return readFileSync(path, 'utf8');
    } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
        throw error;
    }
}

const source = readDotEnv('.env');
if (source !== undefined) applyDotEnv(source, process.env);
