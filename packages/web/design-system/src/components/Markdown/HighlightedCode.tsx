import type { Root } from 'hast';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { useEffect, useState, type ReactNode } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';

// Code in a language, drawn plain at once and coloured once the highlighter chunk is loaded.

type Highlighter = typeof import('./highlight');

let loading: Promise<Highlighter> | null = null;

/** Loads the highlighter once, for every block on the page. */
function loadHighlighter(): Promise<Highlighter> {
    loading ??= import('./highlight');
    return loading;
}

/** The syntax tree as React elements (text only: hast carries no raw HTML here). */
function rendered(tree: Root): ReactNode {
    return toJsxRuntime(tree, { Fragment, jsx, jsxs });
}

export interface HighlightedCodeProps {
    readonly code: string;
    /** A fence's language or a file's extension (`ts`, `bash`); plain text when unknown. */
    readonly language: string | null;
}

/** The code's text, coloured by its language when the highlighter knows it. */
export function HighlightedCode({ code, language }: HighlightedCodeProps) {
    const [tree, setTree] = useState<{ key: string; tree: Root | null } | null>(null);
    const key = `${language ?? ''}\u0000${code}`;
    useEffect(() => {
        if (language === null || language === '') return;
        let live = true;
        void loadHighlighter()
            .then((highlighter) => {
                if (live) setTree({ key, tree: highlighter.highlightTree(code, language) });
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [code, language, key]);
    const current = tree !== null && tree.key === key ? tree.tree : null;
    return <code className="hljs">{current === null ? code : rendered(current)}</code>;
}
