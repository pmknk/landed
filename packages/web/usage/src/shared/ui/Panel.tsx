import { useId, type ReactNode } from 'react';

export interface PanelProps {
    readonly heading: ReactNode;
    /** Beside the heading, at the end: a summary, controls. */
    readonly aside?: ReactNode;
    readonly className?: string;
    readonly children: ReactNode;
}

/** A card of the Usage page: a `section` named by its `h2`, on the page's ground. */
export function Panel({ heading, aside, className, children }: PanelProps) {
    const headingId = useId();
    return (
        <section
            aria-labelledby={headingId}
            className={`flex min-w-0 flex-col gap-4 rounded-box border border-line bg-background p-5 ${className ?? ''}`}
        >
            <div className="flex flex-wrap items-center gap-3">
                <h2 id={headingId} className="flex-[1_1_12rem] text-h2">
                    {heading}
                </h2>
                {aside}
            </div>
            {children}
        </section>
    );
}
