import { useEffect, useState } from 'react';

/** Now, in epoch milliseconds, read again every `everyMs`, so relative times move on. */
export function useNow(everyMs = 30_000): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), everyMs);
        return () => clearInterval(timer);
    }, [everyMs]);
    return now;
}
