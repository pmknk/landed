import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { HighlightedCode } from './HighlightedCode';

export interface CodeViewProps extends Omit<ComponentProps<'pre'>, 'children'> {
    readonly code: string;
    /** A language or a file extension (`sh`, `py`, `json`); plain text when unknown. */
    readonly language: string | null;
}

/** A read-only view of code, coloured by its language once the highlighter is loaded. */
export function CodeView({ code, language, className, ...props }: CodeViewProps) {
    return (
        <pre
            tabIndex={0}
            data-slot="code-view"
            className={cn('md-code-view', className)}
            {...props}
        >
            <HighlightedCode code={code} language={language} />
        </pre>
    );
}
