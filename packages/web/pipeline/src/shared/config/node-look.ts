import {
    Bot,
    Check,
    FlaskConical,
    GitBranch,
    GitPullRequest,
    Globe,
    Hourglass,
    Layers,
    LogOut,
    Play,
    PlugZap,
    SquareTerminal,
    ListChecks,
    Ticket,
    UserRound,
    Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** What a block on the map, or an entry of the Add toolbar, looks like. */
export type NodeLook =
    | 'start'
    | 'done'
    | 'agent'
    | 'writeTests'
    | 'runTests'
    | 'person'
    | 'script'
    | 'http'
    | 'tool'
    | 'condition'
    | 'push'
    | 'wait'
    | 'subPipeline'
    | 'mcp'
    | 'mcpServer'
    | 'subpipeline'
    | 'input'
    | 'output';

/** Each look's icon, its tile colours and the colour of its small capitals ("AGENT · …"). */
export const NODE_LOOK: Record<
    NodeLook,
    { readonly icon: LucideIcon; readonly tile: string; readonly eyebrow: string }
> = {
    start: { icon: Ticket, tile: 'bg-primary text-primary-foreground', eyebrow: 'text-info-text' },
    done: { icon: Check, tile: 'bg-ok-bg text-ok-text', eyebrow: 'text-ok-text' },
    agent: { icon: Bot, tile: 'bg-info-bg text-info-text', eyebrow: 'text-info-text' },
    // The test presets: agent blocks that write or run Landed's tests.
    writeTests: {
        icon: ListChecks,
        tile: 'bg-tile-1 text-tile-1-text',
        eyebrow: 'text-tile-1-text',
    },
    runTests: { icon: FlaskConical, tile: 'bg-ok-bg text-ok-text', eyebrow: 'text-ok-text' },
    person: { icon: UserRound, tile: 'bg-warn-bg text-warn-text', eyebrow: 'text-warn-text' },
    script: { icon: SquareTerminal, tile: 'bg-muted-bg text-text-2', eyebrow: 'text-text-2' },
    http: { icon: Globe, tile: 'bg-ok-bg text-ok-text', eyebrow: 'text-ok-text' },
    tool: { icon: Wrench, tile: 'bg-tile-4 text-tile-4-text', eyebrow: 'text-tile-4-text' },
    condition: { icon: GitBranch, tile: 'bg-mod-bg text-mod-text', eyebrow: 'text-mod-text' },
    push: { icon: GitPullRequest, tile: 'bg-tile-2 text-tile-2-text', eyebrow: 'text-tile-2-text' },
    wait: { icon: Hourglass, tile: 'bg-tile-3 text-tile-3-text', eyebrow: 'text-tile-3-text' },
    subPipeline: { icon: Layers, tile: 'bg-tile-1 text-tile-1-text', eyebrow: 'text-tile-1-text' },
    // Library blocks by their kind, and a sub-pipeline's own ends.
    mcp: { icon: Wrench, tile: 'bg-tile-4 text-tile-4-text', eyebrow: 'text-tile-4-text' },
    // A whole MCP server an agent attaches: the plug MCP servers have everywhere in Landed.
    mcpServer: { icon: PlugZap, tile: 'bg-info-bg text-info-text', eyebrow: 'text-info-text' },
    subpipeline: { icon: Layers, tile: 'bg-tile-1 text-tile-1-text', eyebrow: 'text-tile-1-text' },
    input: { icon: Play, tile: 'bg-primary text-primary-foreground', eyebrow: 'text-info-text' },
    output: { icon: LogOut, tile: 'bg-ok-bg text-ok-text', eyebrow: 'text-ok-text' },
};
