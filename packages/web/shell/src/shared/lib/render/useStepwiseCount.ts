import { startTransition, useEffect, useState } from 'react';

/**
 * How many of a list's `total` items to draw: `first` at once, then `step` more each frame, as
 * transitions. A page of a few hundred rows then appears with its first screen at once and
 * fills in below without holding the page; the count only grows, so a list drawn once stays.
 */
export function useStepwiseCount(total: number, first = 40, step = 60): number {
    const [count, setCount] = useState(first);
    useEffect(() => {
        if (count >= total) return;
        const frame = requestAnimationFrame(() =>
            startTransition(() => setCount((drawn) => drawn + step)),
        );
        return () => cancelAnimationFrame(frame);
    }, [count, total, step]);
    return Math.min(total, count);
}
