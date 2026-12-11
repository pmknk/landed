import type { Root } from 'hast';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import type { ReactNode } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { createLowlight } from 'lowlight';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

// The code highlighter, loaded on demand (a separate chunk): lowlight with a short list of
// highlight.js grammars. It answers a syntax tree (hast) that React draws as elements, so no
// HTML string is ever put into the page.

const lowlight = createLowlight({
    bash,
    css,
    diff,
    go,
    javascript,
    json,
    markdown,
    python,
    shell,
    sql,
    typescript,
    xml,
    yaml,
});

/** Other names people give the languages above in a fence or a file extension. */
const ALIASES: Readonly<Record<string, string>> = {
    sh: 'bash',
    zsh: 'bash',
    console: 'shell',
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    py: 'python',
    yml: 'yaml',
    md: 'markdown',
    html: 'xml',
    svg: 'xml',
    patch: 'diff',
};

/** The grammar's name for a fence's language or an extension; null when there is none. */
export function languageOf(name: string): string | null {
    const lower = name.trim().toLowerCase();
    const known = ALIASES[lower] ?? lower;
    return lowlight.registered(known) ? known : null;
}

/** The code's syntax tree in `language`; null when that language is not known. */
export function highlightTree(code: string, language: string): Root | null {
    const known = languageOf(language);
    return known === null ? null : lowlight.highlight(known, code);
}

/**
 * The code coloured as React elements (text only: hast carries no raw HTML here); null when
 * the language is not known. Lives in this lazily loaded module with the highlighter.
 */
export function highlightedNodes(code: string, language: string): ReactNode | null {
    const tree = highlightTree(code, language);
    return tree === null ? null : toJsxRuntime(tree, { Fragment, jsx, jsxs });
}
