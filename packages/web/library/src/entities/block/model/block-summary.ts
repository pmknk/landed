import type { Block } from '@landed/contracts';

/** A URL without its scheme, for a one-line summary (`GET jira.example.com/rest/…`). */
export const shortUrl = (url: string): string => url.replace(/^https?:\/\//, '');

/**
 * A block's one-line summary: its request, its repository file, or its script's first line
 * that does something (not a comment or a shell `set -…`).
 */
export function blockSummary(block: Block): string {
    if (block.kind === 'http') return `${block.request.method} ${shortUrl(block.request.url)}`;
    if (block.script.language === 'repo-file') return block.script.path;
    const line = block.script.code
        .split('\n')
        .map((one) => one.trim())
        .find((one) => one !== '' && !one.startsWith('#') && !/^set -/.test(one));
    return line ?? '';
}
