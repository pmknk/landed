import type { ReactNode } from 'react';
import { ConductorMark } from '../../../entities/conductor';

export interface ConductorChromeProps {
    /** What the top bar shows after "Conductor". */
    readonly bar?: ReactNode;
    /** The close button (Esc): back to Landed. */
    readonly close: ReactNode;
    readonly children: ReactNode;
}

/**
 * Conductor's own frame, outside the app layout: a thin top bar with the Landed mark and
 * "Conductor", then the view. No sidebar, breadcrumbs or tabs.
 */
export function ConductorChrome({ bar, close, children }: ConductorChromeProps) {
    return (
        <div className="flex h-dvh min-h-0 flex-col bg-surface text-foreground">
            <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-background px-4">
                <ConductorMark />
                <span className="text-body-lg font-semibold">Conductor</span>
                <div className="flex min-w-0 flex-1 items-center gap-3">{bar}</div>
                {close}
            </header>
            <div className="relative flex min-h-0 flex-1">{children}</div>
        </div>
    );
}
