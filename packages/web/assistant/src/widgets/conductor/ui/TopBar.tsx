import { Link } from '@tanstack/react-router';
import type { ConductorMode, ConductorSessionView } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@landed/design-system';
import {
    ArrowUpRight,
    ChevronDown,
    FlaskConical,
    PanelLeft,
    PanelRight,
    Pause,
    Play,
    ShieldCheck,
    Square,
    Ticket,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { ConductorStatusPill, usd } from '../../../entities/conductor';
import { cx } from '../../../shared/lib/cx';
import type { SheetName } from '../model/sheets';

export const MODE_LABEL: Readonly<Record<ConductorMode, string>> = {
    approve: 'Approve plan',
    auto: 'Auto',
    autoConfirmAgents: 'Auto + confirm agents',
};

export interface TopBarProps {
    readonly session: ConductorSessionView;
    readonly open: ReadonlySet<SheetName>;
    readonly onToggle: (sheet: SheetName) => void;
    readonly onMode: (mode: ConductorMode) => void;
    readonly onPause: () => void;
    readonly onResume: () => void;
    readonly onStop: () => void;
    /** Narrow windows show the sheet toggles as icons only. */
    readonly compact: boolean;
}

/** Spend against the budget, as a small ring. */
function BudgetRing({ spent, budget }: { readonly spent: number; readonly budget: number }) {
    const share = budget <= 0 ? 0 : Math.min(1, spent / budget);
    const r = 8;
    const length = 2 * Math.PI * r;
    return (
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 -rotate-90">
            <circle cx="10" cy="10" r={r} fill="none" strokeWidth="2.5" className="stroke-line-2" />
            <circle
                cx="10"
                cy="10"
                r={r}
                fill="none"
                strokeWidth="2.5"
                strokeLinecap="round"
                // A style, not the attribute, so a change animates (300ms).
                style={{ strokeDasharray: `${share * length} ${length}` }}
                className={cx(
                    'transition-[stroke-dasharray,stroke] duration-300 ease-[var(--ease-out)]',
                    share >= 0.9 ? 'stroke-warn' : 'stroke-primary',
                )}
            />
        </svg>
    );
}

function Toggle({
    on,
    onClick,
    icon,
    label,
    keys,
    compact,
}: {
    readonly on: boolean;
    readonly onClick: () => void;
    readonly icon: ReactNode;
    readonly label: string;
    readonly keys: string;
    readonly compact: boolean;
}) {
    return (
        <button
            type="button"
            aria-pressed={on}
            aria-label={compact ? label : undefined}
            onClick={onClick}
            className={cx(
                'inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-body whitespace-nowrap focus-visible:shadow-focus focus-visible:outline-none',
                on
                    ? 'bg-background font-medium text-foreground shadow-[0_0_0_1px_var(--line-2)]'
                    : 'text-text-2 hover:text-foreground',
            )}
        >
            <span aria-hidden="true">{icon}</span>
            {compact ? null : label}
            {compact ? null : <span className="font-mono text-[0.625rem] text-faint">{keys}</span>}
        </button>
    );
}

/**
 * The session's top bar: its title, status pill, the sheet toggles (Context ⌘1, Plan ⌘2,
 * Tests ⌘3), the budget ring, the mode, Pause / Resume and Stop, and the ticket key.
 */
export function TopBar({
    session,
    open,
    onToggle,
    onMode,
    onPause,
    onResume,
    onStop,
    compact,
}: TopBarProps) {
    const status = session.state.status;
    const over = status === 'done' || status === 'stopped' || status === 'failed';
    return (
        <>
            <span aria-hidden="true" className="text-line-3">
                /
            </span>
            <h1 className="min-w-0 truncate text-body-lg font-medium">{session.title}</h1>
            <ConductorStatusPill session={session} />
            <span className="ms-auto" />
            <div className="hidden shrink-0 items-center gap-0.5 rounded-[8px] bg-muted-bg p-0.5 md:flex">
                <Toggle
                    on={open.has('context')}
                    onClick={() => onToggle('context')}
                    icon={<PanelLeft className="size-4" />}
                    label="Context"
                    keys="⌘1"
                    compact={compact}
                />
                <Toggle
                    on={open.has('plan')}
                    onClick={() => onToggle('plan')}
                    icon={<PanelRight className="size-4" />}
                    label="Plan"
                    keys="⌘2"
                    compact={compact}
                />
                <Toggle
                    on={open.has('tests')}
                    onClick={() => onToggle('tests')}
                    icon={<FlaskConical className="size-4" />}
                    label="Tests"
                    keys="⌘3"
                    compact={compact}
                />
            </div>
            <span
                className="flex shrink-0 items-center gap-2 border-s border-line ps-3 text-body whitespace-nowrap tabular-nums"
                title="Spent so far (Planner and steps) of the session's budget"
            >
                <BudgetRing spent={session.costUsd} budget={session.state.limits.budgetUsd} />
                <span className="font-semibold">{usd(session.costUsd)}</span>
                <span className="hidden text-muted-foreground lg:inline">
                    / {usd(session.state.limits.budgetUsd)}
                </span>
            </span>
            <DropdownMenu>
                <DropdownMenuTrigger
                    disabled={over}
                    className="hidden h-8 shrink-0 items-center gap-1.5 rounded-ctl border border-line-2 whitespace-nowrap bg-background px-2.5 text-body hover:bg-muted-bg focus-visible:shadow-focus focus-visible:outline-none lg:inline-flex"
                >
                    <ShieldCheck aria-hidden="true" className="size-4 text-primary" />
                    {MODE_LABEL[session.state.mode]}
                    <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuRadioGroup
                        value={session.state.mode}
                        onValueChange={(value) => onMode(value as ConductorMode)}
                    >
                        {(Object.keys(MODE_LABEL) as ConductorMode[]).map((mode) => (
                            <DropdownMenuRadioItem key={mode} value={mode}>
                                {MODE_LABEL[mode]}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </DropdownMenuContent>
            </DropdownMenu>
            {status === 'running' ? (
                <Button variant="ghost" size="icon" aria-label="Pause" onClick={onPause}>
                    <Pause aria-hidden="true" />
                </Button>
            ) : status === 'paused' ||
              (status === 'waiting' && session.state.waitingOn === 'replan') ? (
                <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Resume"
                    onClick={onResume}
                    disabled={status !== 'paused'}
                >
                    <Play aria-hidden="true" />
                </Button>
            ) : null}
            {!over && session.state.runStartedAt !== null ? (
                <Button variant="ghost" size="icon" aria-label="Stop" onClick={onStop}>
                    <Square aria-hidden="true" />
                </Button>
            ) : null}
            <Link
                to="/projects/$projectId/tickets/$ticketNumber"
                params={{
                    projectId: session.projectId,
                    ticketNumber: String(session.ticket.number),
                }}
                className="hidden shrink-0 items-center gap-1 border-s border-line ps-3 font-mono text-mono-sm whitespace-nowrap text-text-2 no-underline hover:text-link sm:inline-flex"
            >
                <Ticket aria-hidden="true" className="size-3.5" />
                {session.ticket.key}
                <ArrowUpRight aria-hidden="true" className="size-3" />
            </Link>
        </>
    );
}
