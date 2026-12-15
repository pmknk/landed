import type { ChatStep } from '@landed/contracts';
import { enter, useArrivals } from '@landed/design-system';
import {
    Brain,
    ChevronRight,
    FileText,
    Globe,
    Search,
    SquarePen,
    Terminal,
    TriangleAlert,
    Wrench,
    type LucideIcon,
} from 'lucide-react';
import { useId, useState } from 'react';
import { useConductorLogs } from '../model/logs';

const ICON: Record<ChatStep['kind'], LucideIcon> = {
    read: FileText,
    search: Search,
    webSearch: Globe,
    webFetch: Globe,
    memoryRead: Brain,
    memorySearch: Brain,
    memorySave: Brain,
    edit: SquarePen,
    command: Terminal,
    tool: Wrench,
    warning: TriangleAlert,
};

/** A tool's name without its server: `mcp__landed__list_agents` → `list agents`. */
const toolOf = (tool: string): string => tool.replace(/^mcp__[^_]+__/, '').replace(/_/g, ' ');

/**
 * The Planner's log for one moment (what it read and inventoried, the tools it called), folded
 * under the moment: "Show planner log · 7 tool calls". The turn is the Planner's chat message
 * that was running when the moment came; new calls slide in while it works.
 */
export function PlannerLog({
    at = null,
    messageId = null,
}: {
    readonly at?: string | null;
    /** The turn itself (the Planner's running turn), instead of the one at `at`. */
    readonly messageId?: string | null;
}) {
    const { plannerTurnAt, plannerTurn } = useConductorLogs();
    const turn =
        messageId !== null ? plannerTurn(messageId) : at === null ? null : plannerTurnAt(at);
    const [open, setOpen] = useState(false);
    const listId = useId();
    const steps = turn?.steps ?? [];
    const isNew = useArrivals(
        steps.map((step, index) => `${index}:${step.tool}`),
        { scope: turn?.id ?? '' },
    );
    if (turn === null || steps.length === 0) return null;
    return (
        <div className="flex flex-col gap-1.5">
            <button
                type="button"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => setOpen((now) => !now)}
                className="inline-flex items-center gap-1.5 self-start rounded-ctl text-small text-muted-foreground hover:text-foreground"
            >
                <ChevronRight
                    aria-hidden="true"
                    className={`size-3.5 transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
                />
                {open ? 'Hide planner log' : 'Show planner log'} · {steps.length} tool call
                {steps.length === 1 ? '' : 's'}
            </button>
            <ol
                id={listId}
                hidden={!open}
                aria-label="Planner log"
                className="flex max-h-72 flex-col overflow-y-auto rounded-ctl bg-muted-bg/70 px-3 py-2 font-mono text-mono-sm leading-5"
            >
                {steps.map((step, index) => {
                    const Icon = ICON[step.kind];
                    const tool = toolOf(step.tool);
                    const label = step.kind === 'tool' ? '' : step.label;
                    return (
                        <li
                            key={`${index}:${step.tool}`}
                            {...enter(isNew(`${index}:${step.tool}`))}
                            className="flex min-w-0 items-center gap-2 text-text-2"
                        >
                            <span className="w-14 shrink-0 text-faint tabular-nums">
                                {clockOf(step.at)}
                            </span>
                            <Icon aria-hidden="true" className="size-3.5 shrink-0 text-faint" />
                            <span className="shrink-0 text-foreground">{tool}</span>
                            {label !== '' ? (
                                <span className="min-w-0 truncate">{label}</span>
                            ) : null}
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

const clockOf = (iso: string): string => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              hour12: false,
          });
};
