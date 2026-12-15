import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Long tool lists off the command line. An agent's `--allowedTools` and `--disallowedTools`
// grow with its MCP servers' tools ("only these 120 tools"), and on Windows the whole command
// line may hold 32,767 characters. Past `TOOL_LISTS_INLINE_MAX` characters both lists go into
// a settings file of the run (`--settings <run folder>/permissions.json`, `permissions.allow`
// and `permissions.deny`), which Claude Code reads as the same allow and deny rules.

/** The longest the two tool lists may be, together, on the command line. */
export const TOOL_LISTS_INLINE_MAX = 4_000;

const LIST_FLAGS = new Set(['--allowedTools', '--disallowedTools']);

/** A comma-separated tool list's names; a comma inside `Bash(…)` stays in its name. */
const namesOf = (value: string): string[] =>
    value
        .split(/,(?![^(]*\))/)
        .map((name) => name.trim())
        .filter((name) => name !== '');

/**
 * `args` as they are while their tool lists are short; else without `--allowedTools` and
 * `--disallowedTools`, which are written to `<folder>/permissions.json`, and with
 * `--settings <that file>`.
 */
export async function withToolListsInFile(
    args: readonly string[],
    folder: string,
): Promise<string[]> {
    let length = 0;
    for (const [index, arg] of args.entries()) {
        if (LIST_FLAGS.has(args[index - 1] ?? '')) length += arg.length;
    }
    if (length <= TOOL_LISTS_INLINE_MAX) return [...args];
    const allow: string[] = [];
    const deny: string[] = [];
    const kept: string[] = [];
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index] ?? '';
        if (LIST_FLAGS.has(arg) && index + 1 < args.length) {
            (arg === '--allowedTools' ? allow : deny).push(...namesOf(args[index + 1] ?? ''));
            index += 1;
            continue;
        }
        kept.push(arg);
    }
    const file = join(folder, 'permissions.json');
    await writeFile(file, `${JSON.stringify({ permissions: { allow, deny } }, null, 4)}\n`, {
        mode: 0o600,
    });
    return [...kept, '--settings', file];
}
