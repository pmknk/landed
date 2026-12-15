import { useRef, useState } from 'react';

/**
 * Which items of a list arrived after it was first drawn, so only those play the enter
 * animation (`data-enter`, motion.css): not the items a page or chat opens with, not older
 * ones drawn in steps above them, not a list coming back from the cache. `keys` are the
 * list's item keys; nothing counts as arrived until `ready` (the list's data has loaded).
 * A new `scope` (another chat, another session) starts over. Returns `isNew(key)`, stable for
 * an item once it arrived, so its attribute does not flip and the animation plays once, when
 * the element is inserted.
 */
export function useArrivals(
    keys: readonly string[],
    { ready = true, scope = '' }: { readonly ready?: boolean; readonly scope?: string } = {},
): (key: string) => boolean {
    const known = useRef<{ scope: string; keys: Set<string> } | null>(null);
    if (ready && (known.current === null || known.current.scope !== scope)) {
        known.current = { scope, keys: new Set(keys) };
    }
    const first = known.current;
    return (key: string) => first !== null && !first.keys.has(key);
}

/**
 * True once `present` turned true after the component's first render, and from then on: a
 * block that appears inside an item already on screen (an answer starting to stream, its
 * actions once it ends) enters, one there from the start does not.
 */
export function useAppeared(present: boolean): boolean {
    const [atFirst] = useState(present);
    const appeared = useRef(false);
    if (present && !atFirst) appeared.current = true;
    return appeared.current;
}

/**
 * The attribute that plays the enter animation, spread onto an element: `{...enter(isNew)}`;
 * `'mark'` for a status mark that replaced another (a fade with a small scale).
 */
export function enter(on: boolean, kind: '' | 'mark' = ''): { 'data-enter'?: '' | 'mark' } {
    return on ? { 'data-enter': kind } : {};
}

/**
 * True once `value` differs from what it was on the first render: a status mark keyed by its
 * state (`key={state}`) cross-fades in when the state changes, not when the page opens.
 */
export function useChanged(value: string): boolean {
    const [atFirst] = useState(value);
    const changed = useRef(false);
    if (value !== atFirst) changed.current = true;
    return changed.current;
}
