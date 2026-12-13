import type { McpTemplateCategory, McpTemplateIcon as IconKey } from '@landed/contracts';
import {
    BookOpen,
    Bug,
    Database,
    GitBranch,
    GitMerge,
    Globe,
    Layers,
    ListChecks,
    MessageSquare,
    Notebook,
    PenTool,
    Ticket,
    type LucideIcon,
} from 'lucide-react';
import { ICON_TILE } from '../../../shared/ui/text-styles';

const ICONS: Record<IconKey, LucideIcon> = {
    ticket: Ticket,
    'list-checks': ListChecks,
    'git-branch': GitBranch,
    'git-merge': GitMerge,
    bug: Bug,
    'book-open': BookOpen,
    notebook: Notebook,
    'message-square': MessageSquare,
    database: Database,
    globe: Globe,
    'pen-tool': PenTool,
    layers: Layers,
};

/** A category's tile colours: one tone per kind of tool. */
const TONES: Record<McpTemplateCategory, string> = {
    issueTracking: 'bg-info-bg text-info-text',
    codeHosting: 'bg-muted-bg text-foreground',
    errorsMonitoring: 'bg-err-bg text-err-text',
    docsKnowledge: 'bg-ok-bg text-ok-text',
    chat: 'bg-mod-bg text-mod-text',
    databases: 'bg-warn-bg text-warn-text',
    browser: 'bg-info-bg text-info-text',
    design: 'bg-mod-bg text-mod-text',
};

export interface McpTemplateIconProps {
    readonly icon: IconKey;
    readonly category: McpTemplateCategory;
    /** `sm` 28px in lists, `md` 36px in the gallery, `lg` 44px in a header. */
    readonly size?: 'sm' | 'md' | 'lg';
    readonly muted?: boolean;
}

/** A template's generic picture (no logos) on its category's tile. Decorative. */
export function McpTemplateIcon({
    icon,
    category,
    size = 'md',
    muted = false,
}: McpTemplateIconProps) {
    const Icon = ICONS[icon];
    const box = size === 'lg' ? 'size-11' : size === 'md' ? 'size-9' : 'size-7 rounded-[8px]';
    return (
        <span
            aria-hidden="true"
            className={`${ICON_TILE} ${box} ${muted ? 'bg-muted-bg text-muted-foreground' : TONES[category]}`}
        >
            <Icon className={size === 'sm' ? 'size-3.5' : 'size-[18px]'} strokeWidth={1.9} />
        </span>
    );
}
