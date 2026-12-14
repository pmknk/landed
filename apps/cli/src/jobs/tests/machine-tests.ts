import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
    MAX_TEST_MARKDOWN_LENGTH,
    MAX_TEST_SCRIPT_LENGTH,
    type WorkerMachineTest,
} from '@landed/contracts';
import type { WorkerApiClient } from '../../worker/api-client';
import { landedHome } from '../workspace';

// This machine's own tests: `<landed home>/tests/**/*.md` (folders are areas), each with its
// cached Playwright script `<name>.spec.ts` next to it. The worker reads them on start, every
// 20 s and after an agent wrote one, and sends them to Landed when something changed (and at
// least every 10 minutes), where they show read only and run only on this worker. Links are
// never followed; hidden folders and `node_modules` are skipped.

/** The folder of this machine's tests. */
export const machineTestsDir = (): string => join(landedHome(), 'tests');

const LOOK_EVERY_MS = 20_000;
const SEND_AT_LEAST_EVERY_MS = 10 * 60_000;
/** The most tests read from one machine. */
const MAX_TESTS = 2000;

/** Every test file under the folder, by path inside it, with its cached script. */
export async function readMachineTests(root = machineTestsDir()): Promise<WorkerMachineTest[]> {
    const found: WorkerMachineTest[] = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
        const names = await readdir(dir).catch(() => [] as string[]);
        for (const name of names.sort()) {
            if (found.length >= MAX_TESTS) return;
            if (name.startsWith('.') || name === 'node_modules') continue;
            const path = join(dir, name);
            const info = await lstat(path).catch(() => null);
            if (info === null) continue;
            const inside = prefix === '' ? name : `${prefix}/${name}`;
            if (info.isDirectory()) {
                await walk(path, inside);
                continue;
            }
            if (!info.isFile() || !name.toLowerCase().endsWith('.md')) continue;
            if (info.size > MAX_TEST_MARKDOWN_LENGTH * 4) continue;
            const markdown = await readFile(path, 'utf8').catch(() => null);
            if (markdown === null || markdown.length > MAX_TEST_MARKDOWN_LENGTH) continue;
            const scriptPath = path.replace(/\.md$/i, '.spec.ts');
            const scriptInfo = await lstat(scriptPath).catch(() => null);
            const script =
                scriptInfo !== null &&
                scriptInfo.isFile() &&
                scriptInfo.size <= MAX_TEST_SCRIPT_LENGTH
                    ? await readFile(scriptPath, 'utf8').catch(() => null)
                    : null;
            found.push({ path: inside, markdown, script });
        }
    };
    await walk(root, '');
    return found;
}

/** Sends this machine's tests to Landed when they change. */
export class MachineTestsSync {
    private static current: MachineTestsSync | null = null;
    private lastDigest = '';
    private lastSentAt = 0;
    private timer: NodeJS.Timeout | null = null;
    private running = false;

    constructor(
        private readonly api: WorkerApiClient,
        private readonly signal: AbortSignal,
    ) {}

    /** Reads the tests again soon, e.g. after an agent wrote one. */
    static nudge(): void {
        void MachineTestsSync.current?.look();
    }

    start(): void {
        MachineTestsSync.current = this;
        void this.look();
        this.timer = setInterval(() => void this.look(), LOOK_EVERY_MS);
        this.timer.unref();
        this.signal.addEventListener('abort', () => {
            if (this.timer !== null) clearInterval(this.timer);
        });
    }

    private async look(): Promise<void> {
        if (this.running || this.signal.aborted) return;
        this.running = true;
        try {
            const tests = await readMachineTests();
            const digest = createHash('sha256').update(JSON.stringify(tests)).digest('hex');
            const due = Date.now() - this.lastSentAt > SEND_AT_LEAST_EVERY_MS;
            if (digest === this.lastDigest && !due) return;
            const answer = await this.api.reportMachineTests({ tests }, this.signal);
            if (digest !== this.lastDigest) {
                console.log(
                    `Machine tests: ${answer.recorded} in ~/.landed/tests${answer.skipped.length > 0 ? ` (left out, no id or title: ${answer.skipped.join(', ')})` : ''}`,
                );
            }
            this.lastDigest = digest;
            this.lastSentAt = Date.now();
        } catch (error) {
            // An older API without the route, or Landed away: tried again later.
            if (process.env['LANDED_DEBUG']) {
                console.log(
                    `Machine tests not sent: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
        } finally {
            this.running = false;
        }
    }
}
