import type { ConductorPlace, ConductorStep } from '@landed/contracts';
import { FolderGit2, Monitor, Upload, Wand2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { clock, initialsOf, PLACE_LABEL } from '../../../entities/conductor';
import { cx } from '../../../shared/lib/cx';

/** A moment's small caps label, its time, and what sits at its right. */
export function MomentLabel({
    children,
    at,
    right,
}: {
    readonly children: ReactNode;
    readonly at?: string | null;
    readonly right?: ReactNode;
}) {
    return (
        <div className="flex items-center gap-3">
            <h2 className="text-caption font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                {children}
            </h2>
            <span className="ms-auto flex items-center gap-3">
                {right}
                {at ? (
                    <time className="text-small text-faint tabular-nums">{clock(at)}</time>
                ) : null}
            </span>
        </div>
    );
}

const AVATAR_TONE = ['text-info-text', 'text-ok-text', 'text-warn-text', 'text-tile-4-text'];

/** A step's avatar: a monitor for a machine agent, a dashed ring for a draft, else initials. */
export function StepAvatar({
    step,
    size = 'md',
    pulse = false,
}: {
    readonly step: Pick<ConductorStep, 'agentName' | 'place' | 'kind'>;
    readonly size?: 'sm' | 'md';
    readonly pulse?: boolean;
}) {
    const dim = size === 'md' ? 'size-9 text-[0.6875rem]' : 'size-6 text-[0.5625rem]';
    const tone =
        AVATAR_TONE[(step.agentName.charCodeAt(0) + step.agentName.length) % AVATAR_TONE.length];
    return (
        <span
            aria-hidden="true"
            className={cx(
                'relative z-[1] inline-flex shrink-0 items-center justify-center rounded-full bg-background font-semibold',
                dim,
                step.place === 'draft'
                    ? 'border-[1.5px] border-dashed border-tile-4-text text-tile-4-text'
                    : 'border border-line-2',
                step.place !== 'draft' && step.place !== 'machine' && step.kind !== 'push' && tone,
                pulse && 'shadow-[0_0_0_4px_var(--info-bg)] motion-safe:animate-pulse',
            )}
        >
            {step.kind === 'push' ? (
                <Upload className="size-3.5 text-ok" />
            ) : step.place === 'machine' ? (
                <Monitor className="size-3.5 text-muted-foreground" />
            ) : (
                initialsOf(step.agentName)
            )}
        </span>
    );
}

/** Where a step runs: Landed, a repository, a machine (its worker), a draft, an environment. */
export function PlaceChip({
    place,
    worker,
    repo,
}: {
    readonly place: ConductorPlace;
    readonly worker?: string;
    readonly repo?: string | null;
}) {
    if (place === 'builtin') return null;
    const style: Record<ConductorPlace, string> = {
        landed: 'bg-info-bg text-info-text',
        repo: 'bg-muted-bg text-text-2',
        machine: 'bg-muted-bg text-text-2',
        draft: 'bg-tile-4 text-tile-4-text',
        builtin: '',
    };
    return (
        <span
            className={cx(
                'inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] px-1.5 text-small font-medium whitespace-nowrap',
                style[place],
            )}
        >
            {place === 'landed' ? (
                <span className="inline-flex size-3 items-center justify-center rounded-[3px] bg-primary text-[0.5rem] font-bold text-primary-foreground">
                    L
                </span>
            ) : place === 'machine' ? (
                <Monitor aria-hidden="true" className="size-3" />
            ) : place === 'repo' ? (
                <FolderGit2 aria-hidden="true" className="size-3" />
            ) : (
                <Wand2 aria-hidden="true" className="size-3" />
            )}
            {place === 'machine'
                ? (worker ?? 'machine')
                : place === 'repo'
                  ? (repo ?? 'repo')
                  : PLACE_LABEL[place]}
        </span>
    );
}

/** An environment chip (`env-local`), green. */
export function EnvChip({ name }: { readonly name: string }) {
    return (
        <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] bg-ok-bg px-1.5 text-small font-medium text-ok-text">
            <span
                aria-hidden="true"
                className="inline-block size-2.5 rounded-[2px] border border-current"
            />
            {name}
        </span>
    );
}

/** A test chip: id with its state. */
export function TestChip({
    id,
    state,
}: {
    readonly id: string;
    readonly state: 'passed' | 'failed' | 'running' | 'pending';
}) {
    const style = {
        passed: 'bg-ok-bg text-ok-text',
        failed: 'bg-err-bg text-err-text',
        running: 'bg-info-bg text-info-text',
        pending: 'bg-muted-bg text-text-2',
    }[state];
    const mark = { passed: '✓', failed: '✕', running: '◌', pending: '○' }[state];
    return (
        <span
            className={cx(
                'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 font-mono text-mono-sm whitespace-nowrap',
                style,
            )}
        >
            <span aria-hidden="true">{mark}</span>
            {id}
        </span>
    );
}

/** The repository a step works in, for its chip. */
export const repoOf = (step: ConductorStep): string | null =>
    step.agent !== null && 'repo' in step.agent
        ? step.agent.repo.repoKey
        : (step.repos?.[0] ?? null);
