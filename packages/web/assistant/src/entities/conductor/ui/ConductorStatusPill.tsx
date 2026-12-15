import type { ConductorSessionView } from '@landed/contracts';
import { cx } from '../../../shared/lib/cx';
import { DOT_CLASS, statusOf, TONE_CLASS } from '../model/format';

export interface ConductorStatusPillProps {
    readonly session: Pick<ConductorSessionView, 'state' | 'ticket'>;
    readonly className?: string;
}

/** The session's status as a pill: "Waiting for you" (amber), "Running · 5 of 7", "Done". */
export function ConductorStatusPill({ session, className }: ConductorStatusPillProps) {
    const { tone, label } = statusOf(session);
    return (
        <span
            className={cx(
                'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-small font-medium whitespace-nowrap',
                TONE_CLASS[tone],
                className,
            )}
        >
            <span aria-hidden="true" className={cx('size-1.5 rounded-full', DOT_CLASS[tone])} />
            {label}
        </span>
    );
}
