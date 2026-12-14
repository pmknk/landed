import { Fragment } from 'react';

export interface HighlightProps {
    readonly text: string;
    /** What to mark, lowercase; nothing is marked when empty. */
    readonly needle: string;
}

/** `text` with each match of a search marked. */
export function Highlight({ text, needle }: HighlightProps) {
    if (needle === '') return text;
    const lower = text.toLowerCase();
    const parts: { readonly text: string; readonly hit: boolean; readonly at: number }[] = [];
    let at = 0;
    for (let found = lower.indexOf(needle); found !== -1; found = lower.indexOf(needle, at)) {
        if (found > at) parts.push({ text: text.slice(at, found), hit: false, at });
        parts.push({ text: text.slice(found, found + needle.length), hit: true, at: found });
        at = found + needle.length;
    }
    if (at < text.length) parts.push({ text: text.slice(at), hit: false, at });
    return (
        <>
            {parts.map((part) =>
                part.hit ? (
                    <mark key={part.at} className="rounded-[3px] bg-warn-bg px-px text-inherit">
                        {part.text}
                    </mark>
                ) : (
                    <Fragment key={part.at}>{part.text}</Fragment>
                ),
            )}
        </>
    );
}
