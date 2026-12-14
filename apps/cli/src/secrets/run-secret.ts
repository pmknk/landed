import { SecretName } from '@landed/contracts';
import { SecretStore } from './secret-store';

// `landed secret set|list|unset`: the worker's secrets, which HTTP blocks read in their
// headers. A value is read from a hidden prompt or from stdin, never from the command line
// (it would stay in the shell history and show in the process list), and never printed.

export const SECRET_USAGE = `Usage: landed secret <set|list|unset> [NAME]

Keeps secrets on this worker for the HTTP blocks that read them, e.g. an API token put in a
header. Values stay on this machine, in a file only you can read; Landed only knows the names.

  landed secret set NAME     asks for the value without showing it, or reads it from stdin:
                             printf %s "$TOKEN" | landed secret set NAME
  landed secret list         lists the names of the secrets that are set
  landed secret unset NAME   removes a secret

NAME is upper-case letters, digits and underscores, starting with a letter (GITHUB_TOKEN).
`;

/** Reads a line from the terminal without echoing it. */
function promptHidden(question: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const input = process.stdin;
        process.stderr.write(question);
        input.setRawMode(true);
        input.resume();
        input.setEncoding('utf8');
        let value = '';
        const done = (error?: Error) => {
            input.setRawMode(false);
            input.pause();
            input.removeListener('data', onData);
            process.stderr.write('\n');
            if (error) reject(error);
            else resolve(value);
        };
        const onData = (chunk: string) => {
            for (const char of chunk) {
                if (char === '\r' || char === '\n') return done();
                if (char === '\u0003') return done(new Error('Cancelled.'));
                if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
                else if (char >= ' ') value += char;
            }
        };
        input.on('data', onData);
    });
}

/** Reads all of stdin, without its one trailing line break. */
async function readStdin(): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
    }
    return Buffer.concat(chunks)
        .toString('utf8')
        .replace(/\r?\n$/, '');
}

function nameOf(raw: string | undefined): string | null {
    const parsed = SecretName.safeParse(raw ?? '');
    return parsed.success ? parsed.data : null;
}

/** Runs `landed secret …` (argv without the `secret` word); resolves with the exit code. */
export async function runSecret(argv: readonly string[]): Promise<number> {
    const [action, rawName, ...extra] = argv;
    if (action === undefined || action === '--help' || action === '-h' || action === 'help') {
        process.stdout.write(SECRET_USAGE);
        return action === undefined ? 2 : 0;
    }
    const store = new SecretStore();
    if (action === 'list' && rawName === '--json') {
        // For Landed Desktop's "Worker secrets": the file's path and the names, never a value.
        try {
            const names = await store.names();
            console.log(JSON.stringify({ path: store.path, names, error: null }));
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.log(JSON.stringify({ path: store.path, names: [], error: message }));
        }
        return 0;
    }
    if (action === 'list') {
        const names = await store.names();
        if (names.length === 0) console.log(`No secrets set (${store.path}).`);
        else for (const name of names) console.log(name);
        if (await store.readableByOthers()) {
            console.error(`! ${store.path} can be read by other users: run chmod 600 on it.`);
        }
        return 0;
    }
    if (action !== 'set' && action !== 'unset') {
        console.error(`✗ Unknown action: ${action}\n`);
        process.stderr.write(SECRET_USAGE);
        return 2;
    }
    const name = nameOf(rawName);
    if (name === null) {
        console.error(
            '✗ Give the secret a NAME of upper-case letters, digits and underscores (GITHUB_TOKEN).',
        );
        return 2;
    }
    if (extra.length > 0) {
        console.error(
            action === 'set'
                ? '✗ Never pass a secret value on the command line: run `landed secret set NAME` and type it, or pipe it on stdin.'
                : '✗ `landed secret unset` takes one NAME.',
        );
        return 2;
    }
    if (action === 'unset') {
        const removed = await store.unset(name);
        console.log(removed ? `✓ Removed ${name}.` : `${name} was not set.`);
        return 0;
    }
    const value = process.stdin.isTTY
        ? await promptHidden(`Value of ${name}: `)
        : await readStdin();
    if (value === '') {
        console.error('✗ The value is empty; nothing was saved.');
        return 1;
    }
    await store.set(name, value);
    console.log(`✓ Saved ${name} in ${store.path}.`);
    return 0;
}
