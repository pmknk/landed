import { useId, type ReactNode } from 'react';

export interface RailCardProps {
    readonly title: string;
    readonly children: ReactNode;
}

/** A card of an editor's right rail: its name as an `h2`, then what it holds. */
export function RailCard({ title, children }: RailCardProps) {
    const headingId = useId();
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-2.5 rounded-box border border-line bg-surface px-4 py-3.5"
        >
            <h2 id={headingId} className="text-body font-semibold">
                {title}
            </h2>
            {children}
        </section>
    );
}
