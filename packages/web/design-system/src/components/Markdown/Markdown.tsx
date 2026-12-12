import { lazy, Suspense, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

// Markdown as Landed shows it: GitHub-flavoured (headings, lists, task lists, tables, links,
// code, quotes), styled with the design tokens. Raw HTML in the text is never rendered (it is
// dropped), links go only to http(s) and mailto addresses and open in a new tab
// (`rel="noopener noreferrer"`), and images are never loaded: an https image shows as a link to
// it, with its alt text. The renderer (react-markdown, remark-gfm) is its own chunk, loaded on
// first use, and fenced code is coloured by a highlighter chunk loaded after it; until the
// renderer is there the text shows as written.

const MarkdownRenderer = lazy(() => import('./MarkdownRenderer'));

export { safeUrl } from './safe-url';

export interface MarkdownProps extends Omit<ComponentProps<'div'>, 'children'> {
    /** The Markdown text. */
    readonly children: string;
    /**
     * Shows a YAML frontmatter at the top (SKILL.md's `---` block) as a table of its fields
     * above the body; without it the block shows as written.
     */
    readonly frontmatter?: boolean;
    /** The frontmatter table's caption, read by screen readers ("Frontmatter"). */
    readonly frontmatterLabel?: string;
    /** Smaller type and spacing, for timelines and lists. */
    readonly compact?: boolean;
    /**
     * Renders a link the safe rules would drop (a path of the app), or null to drop it. Only
     * the paths the caller knows should be followed.
     */
    readonly renderLink?: (href: string, children: ReactNode) => ReactNode | null;
}

/** Markdown rendered as elements, safely. */
export function Markdown(props: MarkdownProps) {
    return (
        <Suspense
            fallback={
                <div
                    data-slot="markdown"
                    className={cn('md-prose whitespace-pre-wrap', props.className)}
                >
                    {props.children}
                </div>
            }
        >
            <MarkdownRenderer {...props} />
        </Suspense>
    );
}
