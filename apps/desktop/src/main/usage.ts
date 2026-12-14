import { readdir, readFile } from 'node:fs/promises';
import { run } from './processes.js';

// CPU and memory of each worker with everything it started (its `claude` sessions, git…):
// Linux reads /proc twice a sample apart, macOS asks `ps`. Windows shows none for now.

export interface Usage {
    /** Percent of one core. */
    readonly cpu: number;
    readonly memoryMb: number;
}

interface ProcessRow {
    readonly pid: number;
    readonly ppid: number;
    /** Linux: CPU ticks so far; macOS: percent. */
    readonly cpu: number;
    readonly rssKb: number;
}

const PAGE_KB = 4;
const TICKS_PER_SECOND = 100;

async function linuxRows(): Promise<ProcessRow[]> {
    const rows: ProcessRow[] = [];
    for (const entry of await readdir('/proc')) {
        if (!/^\d+$/.test(entry)) continue;
        try {
            const stat = await readFile(`/proc/${entry}/stat`, 'utf8');
            // The command is in parentheses and may hold spaces: split after the last ')'.
            const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
            rows.push({
                pid: Number(entry),
                ppid: Number(fields[1]),
                cpu: Number(fields[11]) + Number(fields[12]),
                rssKb: Number(fields[21]) * PAGE_KB,
            });
        } catch {
            // It ended meanwhile.
        }
    }
    return rows;
}

async function macRows(): Promise<ProcessRow[]> {
    const ps = await run('ps', ['-A', '-o', 'pid=,ppid=,pcpu=,rss='], { timeoutMs: 4_000 });
    return ps.stdout
        .split('\n')
        .map((line) => line.trim().split(/\s+/).map(Number))
        .filter((fields) => fields.length === 4 && fields.every(Number.isFinite))
        .map(([pid = 0, ppid = 0, cpu = 0, rssKb = 0]) => ({ pid, ppid, cpu, rssKb }));
}

/** Every pid in the tree under `root`, `root` included. */
function treeOf(root: number, rows: readonly ProcessRow[]): Set<number> {
    const children = new Map<number, number[]>();
    for (const row of rows) children.set(row.ppid, [...(children.get(row.ppid) ?? []), row.pid]);
    const tree = new Set<number>([root]);
    const queue = [root];
    while (queue.length > 0) {
        for (const child of children.get(queue.shift() ?? -1) ?? []) {
            if (!tree.has(child)) {
                tree.add(child);
                queue.push(child);
            }
        }
    }
    return tree;
}

let previous: { readonly at: number; readonly ticks: Map<number, number> } | null = null;

/** Usage of each tree rooted at `pids`; empty where it cannot be read. */
export async function sampleUsage(pids: readonly number[]): Promise<Map<number, Usage>> {
    const result = new Map<number, Usage>();
    if (process.platform === 'linux') {
        const rows = await linuxRows();
        const byPid = new Map(rows.map((row) => [row.pid, row]));
        const now = Date.now();
        const ticks = new Map(rows.map((row) => [row.pid, row.cpu]));
        for (const pid of pids) {
            const tree = treeOf(pid, rows);
            let used = 0;
            let rss = 0;
            for (const member of tree) {
                const row = byPid.get(member);
                if (row === undefined) continue;
                rss += row.rssKb;
                const before = previous?.ticks.get(member);
                if (before !== undefined) used += row.cpu - before;
            }
            const seconds = previous === null ? 0 : (now - previous.at) / 1000;
            const cpu = seconds > 0 ? (used / TICKS_PER_SECOND / seconds) * 100 : 0;
            result.set(pid, {
                cpu: Math.max(0, Math.round(cpu)),
                memoryMb: Math.round(rss / 1024),
            });
        }
        previous = { at: now, ticks };
    } else if (process.platform === 'darwin') {
        const rows = await macRows();
        const byPid = new Map(rows.map((row) => [row.pid, row]));
        for (const pid of pids) {
            let cpu = 0;
            let rss = 0;
            for (const member of treeOf(pid, rows)) {
                cpu += byPid.get(member)?.cpu ?? 0;
                rss += byPid.get(member)?.rssKb ?? 0;
            }
            result.set(pid, { cpu: Math.round(cpu), memoryMb: Math.round(rss / 1024) });
        }
    }
    return result;
}
