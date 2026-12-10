import type { BlockKind, PipelineNodeKind } from '@landed/contracts';
import {
    Bot,
    Check,
    GitBranch,
    GitPullRequest,
    Globe,
    Hourglass,
    Layers,
    LogOut,
    Play,
    SquareTerminal,
    Ticket,
    UserRound,
    Wrench,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/** Each block kind's icon and tile, as the pipeline map draws them. */
const LOOK: Record<string, { readonly icon: LucideIcon; readonly tile: string }> = {
    start: { icon: Ticket, tile: 'bg-primary text-primary-foreground' },
    done: { icon: Check, tile: 'bg-ok-bg text-ok-text' },
    agent: { icon: Bot, tile: 'bg-info-bg text-info-text' },
    person: { icon: UserRound, tile: 'bg-warn-bg text-warn-text' },
    script: { icon: SquareTerminal, tile: 'bg-muted-bg text-text-2' },
    http: { icon: Globe, tile: 'bg-ok-bg text-ok-text' },
    condition: { icon: GitBranch, tile: 'bg-mod-bg text-mod-text' },
    push: { icon: GitPullRequest, tile: 'bg-tile-2 text-tile-2-text' },
    wait: { icon: Hourglass, tile: 'bg-tile-3 text-tile-3-text' },
    mcp: { icon: Wrench, tile: 'bg-tile-4 text-tile-4-text' },
    subpipeline: { icon: Layers, tile: 'bg-tile-1 text-tile-1-text' },
    input: { icon: Play, tile: 'bg-primary text-primary-foreground' },
    output: { icon: LogOut, tile: 'bg-ok-bg text-ok-text' },
};

export interface NodeKindIconProps {
    readonly kind: PipelineNodeKind;
    /** Library blocks: their kind. */
    readonly blockKind?: BlockKind | null;
    readonly size?: 'sm' | 'md';
}

/** A block's kind as a small tile with its icon; decorative. */
export function NodeKindIcon({ kind, blockKind = null, size = 'md' }: NodeKindIconProps) {
    const look = LOOK[kind === 'block' ? (blockKind ?? 'script') : kind] ?? LOOK['script'];
    const Icon = look?.icon ?? SquareTerminal;
    return (
        <span
            aria-hidden="true"
            className={`inline-flex shrink-0 items-center justify-center rounded-[8px] ${look?.tile ?? ''} ${size === 'sm' ? 'size-6 [&>svg]:size-3.5' : 'size-9 [&>svg]:size-[1.125rem]'}`}
        >
            <Icon strokeWidth={1.9} />
        </span>
    );
}
