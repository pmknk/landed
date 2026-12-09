import { useLinkProps } from '@tanstack/react-router';
import type { CSSProperties, ReactNode } from 'react';

/**
 * What a link of the workspace navigation says with `aria-current`: the shown page,
 * or the item the shown page is below (Projects on a page under `/projects`).
 */
export const NavigationMark = { Page: 'page', Within: 'true' } as const;
export type NavigationMark = (typeof NavigationMark)[keyof typeof NavigationMark];

export interface NavigationLinkProps {
    readonly to: string;
    /** Its `aria-current`; none when the item is not current. */
    readonly mark: NavigationMark | undefined;
    readonly className: string;
    /** The id of the text that describes the link, such as an item's status. */
    readonly describedBy?: string | undefined;
    readonly style?: CSSProperties | undefined;
    readonly children: ReactNode;
}

/**
 * A router link whose `aria-current` is the caller's: the router's own link says "page" on every
 * path at or below its own, which would mark the current project and a page above the shown one
 * as the shown page.
 */
export function NavigationLink({
    to,
    mark,
    className,
    describedBy,
    style,
    children,
}: NavigationLinkProps) {
    const linkProps = useLinkProps({ to, className });
    return (
        <a {...linkProps} style={style} aria-current={mark} aria-describedby={describedBy}>
            {children}
        </a>
    );
}
