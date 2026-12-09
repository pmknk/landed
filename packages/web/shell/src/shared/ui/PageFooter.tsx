import type { ReactNode } from 'react';
import { LegalLinks } from './LegalLinks';

export interface PageFooterProps {
    /** Another domain's actions, placed by `apps/web` after the legal links (ADR 0017). */
    readonly actions?: ReactNode;
}

/**
 * The legal links as quiet crumbs: muted, no underline, the text colour on hover; each keeps
 * its 24px target (LegalLinks).
 */
const LEGAL_LIST =
    'flex flex-wrap gap-x-6 gap-y-1 [&_a]:text-muted-foreground [&_a]:no-underline [&_a]:transition-colors [&_a]:duration-200 [&_a:hover]:text-foreground';

/** The page's contentinfo, drawn outside its `main`: the legal pages, then the actions slot. */
export function PageFooter({ actions }: PageFooterProps) {
    return (
        <footer className="flex flex-wrap items-center gap-x-6 gap-y-1 text-small">
            <LegalLinks className={LEGAL_LIST} />
            {actions}
        </footer>
    );
}
