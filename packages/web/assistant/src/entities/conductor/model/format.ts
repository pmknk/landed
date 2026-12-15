import type {
    ConductorPlace,
    ConductorSessionView,
    ConductorStatus,
    ConductorWaitingOn,
} from '@landed/contracts';

/** "$1.20". */
export const usd = (value: number): string => `$${value.toFixed(2)}`;

/** "18s", "2m", "1m 30s", "41 min". */
export function duration(ms: number): string {
    const seconds = Math.max(0, Math.round(ms / 1000));
    if (seconds < 60) return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    if (minutes >= 10) return `${minutes} min`;
    return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

/** "~2 min", "~20s". */
export function estimate(minutes: number | null): string {
    if (minutes === null) return '';
    if (minutes < 1) return `~${Math.max(5, Math.round(minutes * 60))}s`;
    return `~${Math.round(minutes)} min`;
}

/** "10:14". */
export const clock = (iso: string): string =>
    new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export type Tone = 'info' | 'warn' | 'ok' | 'muted' | 'err';

/** The status pill's tone and words. */
export function statusOf(session: Pick<ConductorSessionView, 'state' | 'ticket'>): {
    tone: Tone;
    label: string;
} {
    return pillOf(session.state.status, session.state.waitingOn, stepLabel(session));
}

function stepLabel(session: Pick<ConductorSessionView, 'state' | 'ticket'>): string {
    const plan = session.state.plans.find(({ version }) => version === session.state.currentPlan);
    if (plan === undefined) return '';
    const index = plan.steps.findIndex(({ id }) => id === session.ticket.currentNodeId);
    return index < 0 ? '' : ` · ${index + 1} of ${plan.steps.length}`;
}

export function pillOf(
    status: ConductorStatus,
    waitingOn: ConductorWaitingOn | null,
    step = '',
): { tone: Tone; label: string } {
    switch (status) {
        case 'planning':
            return { tone: 'info', label: 'Planning' };
        case 'waiting':
            return waitingOn === 'plan'
                ? { tone: 'info', label: 'Plan ready' }
                : { tone: 'warn', label: 'Waiting for you' };
        case 'running':
            return { tone: 'info', label: `Running${step}` };
        case 'replanning':
            return { tone: 'info', label: 'Replanning' };
        case 'paused':
            return { tone: 'warn', label: 'Paused' };
        case 'done':
            return { tone: 'ok', label: 'Done' };
        case 'stopped':
            return { tone: 'muted', label: 'Stopped' };
        case 'failed':
            return { tone: 'err', label: 'Failed' };
    }
}

/** The pill's colours, by tone. */
export const TONE_CLASS: Readonly<Record<Tone, string>> = {
    info: 'bg-info-bg text-info-text',
    warn: 'bg-warn-bg text-warn-text',
    ok: 'bg-ok-bg text-ok-text',
    muted: 'bg-muted-bg text-muted-foreground',
    err: 'bg-err-bg text-err-text',
};

/** The dot's colour, by tone. */
export const DOT_CLASS: Readonly<Record<Tone, string>> = {
    info: 'bg-primary',
    warn: 'bg-warn',
    ok: 'bg-ok',
    muted: 'bg-faint',
    err: 'bg-err',
};

/** Initials of an agent's name for its avatar: "Developer" → "DV", "QA Engineer" → "QA". */
export function initialsOf(name: string): string {
    const words = name.split(/[\s_-]+/).filter(Boolean);
    if (words.length >= 2) return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase();
    const word = words[0] ?? '?';
    const consonant = word.slice(1).match(/[bcdfghjklmnpqrstvwxz]/i)?.[0] ?? word[1] ?? '';
    return `${word[0] ?? ''}${consonant}`.toUpperCase();
}

/** A place's chip words. */
export const PLACE_LABEL: Readonly<Record<ConductorPlace, string>> = {
    landed: 'Landed',
    repo: 'repo',
    machine: 'machine',
    draft: 'draft · this ticket',
    builtin: 'built in',
};
