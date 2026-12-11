import { useEffect, useState, type ReactNode } from 'react';

// Code in a language, drawn plain at once and coloured once the highlighter chunk is loaded.
// Everything that colours (lowlight, the languages, hast to React) is in that chunk.

type Highlighter = typeof import('./highlight');

let loading: Promise<Highlighter> | null = null;

/** Loads the highlighter once, for every block on the page. */
function loadHighlighter(): Promise<Highlighter> {
    loading ??= import('./highlight');
    return loading;
}

export interface HighlightedCodeProps {
    readonly code: string;
    /** A fence's language or a file's extension (`ts`, `bash`); plain text when unknown. */
    readonly language: string | null;
}

/** The code's text, coloured by its language when the highlighter knows it. */
export function HighlightedCode({ code, language }: HighlightedCodeProps) {
    const [nodes, setNodes] = useState<{ key: string; nodes: ReactNode | null } | null>(null);
    const key = `${language ?? ''}\u0000${code}`;
    useEffect(() => {
        if (language === null || language === '') return;
        let live = true;
        void loadHighlighter()
            .then((highlighter) => {
                if (live) setNodes({ key, nodes: highlighter.highlightedNodes(code, language) });
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [code, language, key]);
    const current = nodes !== null && nodes.key === key ? nodes.nodes : null;
    return <code className="hljs">{current === null ? code : current}</code>;
}
