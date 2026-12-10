import { Bot, GitBranch, Globe, Layers, SquareTerminal, UserRound, Wrench } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * What a block looks like on a tile: the custom kinds (`http`, `script`, `mcp`,
 * `subpipeline`), the built-in pieces every workspace has (`agent`, `person`, `condition`,
 * `subPipeline`) and MCP tools (`tool`).
 */
export type BlockLook =
    | 'http'
    | 'script'
    | 'agent'
    | 'person'
    | 'condition'
    | 'subPipeline'
    | 'tool'
    | 'mcp'
    | 'subpipeline';

export const BLOCK_LOOK: Record<BlockLook, { readonly icon: LucideIcon; readonly tone: string }> = {
    http: { icon: Globe, tone: 'bg-ok-bg text-ok-text' },
    script: { icon: SquareTerminal, tone: 'bg-muted-bg text-text-2' },
    agent: { icon: Bot, tone: 'bg-muted-bg text-text-2' },
    person: { icon: UserRound, tone: 'bg-warn-bg text-warn-text' },
    condition: { icon: GitBranch, tone: 'bg-muted-bg text-text-2' },
    subPipeline: { icon: Layers, tone: 'bg-info-bg text-info-text' },
    tool: { icon: Wrench, tone: 'bg-info-bg text-info-text' },
    // A block's own kinds, as `block.kind` names them.
    mcp: { icon: Wrench, tone: 'bg-tile-4 text-tile-4-text' },
    subpipeline: { icon: Layers, tone: 'bg-info-bg text-info-text' },
};
