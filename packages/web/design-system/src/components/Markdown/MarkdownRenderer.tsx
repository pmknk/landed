import type { Element, ElementContent } from 'hast';
import { useMemo, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '../../lib/cn';
import { splitFrontmatter } from './frontmatter';
import { HighlightedCode } from './HighlightedCode';
import { safeUrl } from './safe-url';

// Markdown as Landed shows it: GitHub-flavoured (headings, lists, task lists, tables, links,
// code, quotes), styled with the design tokens. Raw HTML in the text is never rendered (it is
// dropped), links go only to http(s) and mailto addresses and open in a new tab, and images are
// never loaded: an https image shows as a link to it, with its alt text. Fenced code is
// coloured by a highlighter that loads on first use.

/** The text inside a syntax-tree node. */
function textOf(node: ElementContent | Element): string {
    if (node.type === 'text') return node.value;
    if (node.type === 'element') return node.children.map(textOf).join('');
    return '';
}

/** The fence's language from its code element's `language-…` class. */
function languageOfCode(code: Element): string | null {
    const classes = code.properties['className'];
    const list = Array.isArray(classes) ? classes : [];
    const named = list.map(String).find((name) => name.startsWith('language-'));
    return named === undefined ? null : named.slice('language-'.length);
}

/** A component's props without react-markdown's `node`, which is not a DOM attribute. */
function domProps<T extends { node?: unknown }>(props: T): Omit<T, 'node'> {
    const { node, ...rest } = props;
    void node;
    return rest;
}

const COMPONENTS: Components = {
    // Headings sit two levels down: Markdown lives under a page's h1 and a section's h2.
    h1: (props) => <h3 {...domProps(props)}>{props.children}</h3>,
    h2: (props) => <h4 {...domProps(props)}>{props.children}</h4>,
    h3: (props) => <h5 {...domProps(props)}>{props.children}</h5>,
    h4: (props) => <h6 {...domProps(props)}>{props.children}</h6>,
    h5: (props) => <h6 {...domProps(props)}>{props.children}</h6>,
    h6: (props) => <h6 {...domProps(props)}>{props.children}</h6>,
    a: ({ href, children, ...props }) => {
        const url = safeUrl(href ?? '');
        if (url === '') return <span>{children}</span>;
        return (
            <a {...domProps(props)} href={url} target="_blank" rel="noopener noreferrer">
                {children}
            </a>
        );
    },
    img: ({ src, alt }) => {
        const url = typeof src === 'string' && /^https:/i.test(src) ? safeUrl(src) : '';
        const label = alt?.trim() || url;
        if (url === '') return label === '' ? null : <span>{label}</span>;
        return (
            <a href={url} target="_blank" rel="noopener noreferrer">
                {label}
            </a>
        );
    },
    pre: ({ node }) => {
        const code = node?.children.find(
            (child): child is Element => child.type === 'element' && child.tagName === 'code',
        );
        const text = code === undefined ? '' : textOf(code).replace(/\n$/, '');
        return (
            <pre tabIndex={0}>
                <HighlightedCode
                    code={text}
                    language={code === undefined ? null : languageOfCode(code)}
                />
            </pre>
        );
    },
    table: (props) => (
        <div className="md-table">
            <table {...domProps(props)} />
        </div>
    ),
    input: (props) => <input {...domProps(props)} disabled />,
};

const REMARK_PLUGINS = [remarkGfm];
const keepUrl = (url: string): string => url;

/** How many rendered texts are kept per set of components. */
const RENDERED_CACHE_SIZE = 500;

/**
 * Texts already rendered, per set of components, the most recently used last. Parsing is the
 * costly part of showing Markdown (a long chat or run log parses hundreds of texts), and the
 * same texts come back on every poll and every visit of a page: the element tree of a text is
 * kept and drawn again instead.
 */
const rendered = new WeakMap<Components, Map<string, ReactElement>>();

function renderedMarkdown(text: string, components: Components): ReactElement {
    let cache = rendered.get(components);
    if (cache === undefined) {
        cache = new Map();
        rendered.set(components, cache);
    }
    const kept = cache.get(text);
    if (kept !== undefined) {
        cache.delete(text);
        cache.set(text, kept);
        return kept;
    }
    // react-markdown's synchronous `Markdown` is a plain function of its options.
    const element = ReactMarkdown({
        children: text,
        remarkPlugins: REMARK_PLUGINS,
        skipHtml: true,
        urlTransform: keepUrl,
        components,
    });
    cache.set(text, element);
    if (cache.size > RENDERED_CACHE_SIZE) {
        const oldest = cache.keys().next();
        if (!oldest.done) cache.delete(oldest.value);
    }
    return element;
}

interface MarkdownPropsBase extends Omit<ComponentProps<'div'>, 'children'> {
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
     * Renders a link the safe rules would drop (a path of the app, like `/projects/…`), or
     * null to drop it as usual. The caller decides which paths it follows, and how.
     */
    readonly renderLink?: (href: string, children: ReactNode) => ReactNode | null;
}

/** Markdown rendered as elements, safely; nothing for an empty text. */
export default function MarkdownRenderer({
    children,
    frontmatter = false,
    frontmatterLabel = 'Frontmatter',
    compact = false,
    className,
    renderLink,
    ...props
}: MarkdownPropsBase) {
    const components = useMemo<Components>(
        () =>
            renderLink === undefined
                ? COMPONENTS
                : {
                      ...COMPONENTS,
                      a: ({ href, children: text, ...rest }) => {
                          const url = safeUrl(href ?? '');
                          if (url === '') {
                              const own = renderLink(href ?? '', text);
                              return own === null ? <span>{text}</span> : own;
                          }
                          return (
                              <a
                                  {...domProps(rest)}
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                              >
                                  {text}
                              </a>
                          );
                      },
                  },
        [renderLink],
    );
    const split = frontmatter ? splitFrontmatter(children) : null;
    const body = split === null ? children : split.body;
    const tree = useMemo(() => renderedMarkdown(body, components), [body, components]);
    return (
        <div
            data-slot="markdown"
            className={cn('md-prose', compact && 'md-compact', className)}
            {...props}
        >
            {split !== null && split.fields.length > 0 && (
                <div className="md-table md-frontmatter">
                    <table>
                        <caption className="sr-only">{frontmatterLabel}</caption>
                        <tbody>
                            {split.fields.map(([key, value], index) => (
                                <tr key={`${key}-${index}`}>
                                    <th scope="row">{key}</th>
                                    <td>{value}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {tree}
        </div>
    );
}
