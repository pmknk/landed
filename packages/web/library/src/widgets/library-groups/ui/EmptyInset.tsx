import type { ReactNode } from 'react';

export interface EmptyInsetProps {
    /** A decorative tile. */
    readonly icon: ReactNode;
    readonly title: string;
    /** Where this section's items come from. */
    readonly text: ReactNode;
    /** A way to fill it ("New instruction", "Go to Repositories"), or a muted note. */
    readonly action?: ReactNode;
}

/** An empty section of a grouped library page: what would be here, and how it fills. */
export function EmptyInset({ icon, title, text, action }: EmptyInsetProps) {
    return (
        <div className="flex items-start gap-3 rounded-panel border border-dashed border-line-3 px-4 py-4">
            {icon}
            <div className="flex min-w-0 flex-col items-start gap-1.5">
                <p className="font-semibold">{title}</p>
                <p className="max-w-[36rem] text-small text-muted-foreground">{text}</p>
                {action}
            </div>
        </div>
    );
}
