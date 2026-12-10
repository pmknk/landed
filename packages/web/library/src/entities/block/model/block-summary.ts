import type { Block, SubPipelineBlock } from '@landed/contracts';

/** How many blocks a sub-pipeline's map holds, besides its Input and Output nodes. */
export const subPipelineBlockCount = (block: Pick<SubPipelineBlock, 'graph'>): number =>
    block.graph.nodes.filter(({ kind }) => kind !== 'input' && kind !== 'output').length;

/** A URL without its scheme, for a one-line summary (`GET jira.example.com/rest/…`). */
export const shortUrl = (url: string): string => url.replace(/^https?:\/\//, '');

/**
 * A block's one-line summary: its request, its repository file, or its script's first line
 * that does something (not a comment or a shell `set -…`).
 */
export function blockSummary(block: Block): string {
    if (block.kind === 'http') return `${block.request.method} ${shortUrl(block.request.url)}`;
    if (block.kind === 'mcp') return `${block.server.name} · ${block.tool}`;
    if (block.kind === 'subpipeline') {
        return `${subPipelineBlockCount(block)} blocks`;
    }
    if (block.script.language === 'repo-file') return block.script.path;
    const line = block.script.code
        .split('\n')
        .map((one) => one.trim())
        .find((one) => one !== '' && !one.startsWith('#') && !/^set -/.test(one));
    return line ?? '';
}
