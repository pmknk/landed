import type { ReactNode } from 'react';

/** A key cap: `⌘`, `K`, `Esc`. */
export function Kbd({ children }: { readonly children: ReactNode }) {
    return (
        <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-line-2 bg-background px-1 font-mono text-[0.625rem] text-muted-foreground">
            {children}
        </kbd>
    );
}
