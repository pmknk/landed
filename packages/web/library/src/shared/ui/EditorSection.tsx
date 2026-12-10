import { useId, type ReactNode } from 'react';

export interface EditorSectionProps {
    /** The section's name, its `h2`. */
    readonly title: string;
    /** What the section is about, below its name. */
    readonly text?: ReactNode;
    readonly children: ReactNode;
}

/**
 * One section of an editor, as the designs draw them: its name and what it is about in a
 * narrow column, its fields beside it, a line above. Below 900px the two stack.
 */
export function EditorSection({ title, text, children }: EditorSectionProps) {
    const headingId = useId();
    return (
        <section
            aria-labelledby={headingId}
            className="grid gap-x-8 gap-y-3 border-t border-line py-6 first:border-t-0 first:pt-2 min-[56.25rem]:grid-cols-[13.5rem_minmax(0,1fr)]"
        >
            <div className="flex flex-col gap-1">
                <h2 id={headingId} className="text-body font-semibold">
                    {title}
                </h2>
                {text && <p className="text-small text-muted-foreground">{text}</p>}
            </div>
            <div className="flex min-w-0 flex-col gap-4">{children}</div>
        </section>
    );
}
