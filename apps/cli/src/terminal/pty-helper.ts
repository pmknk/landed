import { access, chmod, constants, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// node-pty starts every terminal through a small `spawn-helper` program that ships in its
// prebuilds. Installed from npm it can arrive without its executable bit (node-pty 1.1 on
// macOS), and every spawn then fails with "posix_spawnp failed". The worker sets the bit
// itself, once, before the first terminal.

let checked: Promise<void> | null = null;

export function ensureSpawnHelper(): Promise<void> {
    checked ??= fixSpawnHelper().catch((error: unknown) => {
        console.error(
            `✗ Could not make node-pty's spawn-helper executable: ${messageOf(error)}. Run: chmod +x node_modules/node-pty/prebuilds/*/spawn-helper`,
        );
    });
    return checked;
}

async function fixSpawnHelper(): Promise<void> {
    if (process.platform === 'win32') return;
    const root = dirname(require.resolve('node-pty/package.json'));
    const candidates = [
        join(root, 'prebuilds', `${process.platform}-${process.arch}`, 'spawn-helper'),
        join(root, 'build', 'Release', 'spawn-helper'),
        join(root, 'build', 'Debug', 'spawn-helper'),
    ];
    for (const file of candidates) {
        const found = await stat(file).catch(() => null);
        if (found === null || !found.isFile()) continue;
        const runnable = await access(file, constants.X_OK).then(
            () => true,
            () => false,
        );
        if (runnable) continue;
        await chmod(file, found.mode | 0o111);
        console.log(`✓ Made node-pty's spawn-helper executable (${file})`);
    }
}

/** The first line of an error's message, short enough to show in the browser. */
export function messageOf(error: unknown): string {
    const text = error instanceof Error ? error.message : String(error);
    return (text.split('\n')[0] ?? '').slice(0, 300);
}
