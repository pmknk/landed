import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useReducedMotion } from '../../theme/useReducedMotion';

export interface SpinnerProps {
    readonly className?: string;
}

/**
 * Something is under way (ADR 0042): a decorative `LoaderCircle`, hidden from assistive
 * technology — the words beside it say the state — that turns once a second. Under reduced
 * motion it stands still outright; the base layer's reduced-motion rule would only shorten it to
 * one very fast turn.
 */
export function Spinner({ className }: SpinnerProps) {
    const reducedMotion = useReducedMotion();
    return (
        <LoaderCircle
            aria-hidden="true"
            data-slot="spinner"
            className={cn(!reducedMotion && 'animate-[landed-spin_1s_linear_infinite]', className)}
        />
    );
}
