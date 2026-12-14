import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SpinnerProps {
    readonly className?: string;
}

/**
 * Something is under way (ADR 0042): a decorative `LoaderCircle`, hidden from assistive
 * technology — the words beside it say the state — that turns once a second. Under reduced
 * motion it keeps turning, slowly (base.css): a spinner that stands still reads as stuck, and
 * reduced motion is on by default on many machines (Windows with animations off).
 */
export function Spinner({ className }: SpinnerProps) {
    return (
        <LoaderCircle
            aria-hidden="true"
            data-slot="spinner"
            className={cn('animate-[landed-spin_1s_linear_infinite]', className)}
        />
    );
}
