import { ChevronRight } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';
import { navigationCurrent } from './navigation-current';
import { NavigationLink, NavigationMark } from './NavigationLink';
import {
    NAVIGATION_TILE_CLASS,
    type NavigationItem,
    type NavigationSection,
} from './navigation-section';

/** An item's link: like the "Workspace" group's, bolder while the shown page is below it. */
const ITEM_LINK = [
    'flex min-h-8 min-w-0 flex-1 items-center gap-2.5 rounded-ctl px-1.5 py-1 text-body font-medium text-text-2 no-underline transition-[background-color,color] duration-150 hover:bg-muted-bg hover:text-foreground',
    'aria-[current=page]:bg-muted-bg aria-[current=page]:text-foreground',
    'aria-[current=true]:font-semibold aria-[current=true]:text-foreground',
    'forced-colors:aria-[current=page]:outline forced-colors:aria-[current=page]:-outline-offset-1',
].join(' ');

/** A page below an item: smaller, on a line; the shown one on a fill with a bar on its edge. */
const SUB_LINK = [
    'relative flex min-h-7 items-center rounded-ctl px-2 text-small font-medium text-muted-foreground no-underline transition-[background-color,color] duration-150 hover:bg-muted-bg hover:text-foreground',
    'aria-[current=page]:bg-muted-bg aria-[current=page]:text-foreground',
    "aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-1 aria-[current=page]:before:-start-[0.5625rem] aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-primary aria-[current=page]:before:content-['']",
    'forced-colors:aria-[current=page]:outline forced-colors:aria-[current=page]:-outline-offset-1',
].join(' ');

export interface NavigationSectionListProps {
    readonly section: NavigationSection;
    /** The shown path. */
    readonly pathname: string;
}

/**
 * Another domain's section of the workspace navigation: its heading with its action, then its
 * items, each with a tile, its label and a disclosure button that shows the pages below it.
 * An item the shown page is in, or below, opens by itself.
 */
export function NavigationSectionList({ section, pathname }: NavigationSectionListProps) {
    const headingId = useId();
    return (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
            <div className="flex min-h-7 items-center justify-between gap-2 ps-2">
                <h2
                    id={headingId}
                    className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase"
                >
                    {section.heading}
                </h2>
                {section.action}
            </div>
            {section.items.length > 0 && (
                <ul aria-labelledby={headingId} className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                    {section.items.map((item) => (
                        <NavigationTreeItem key={item.id} item={item} pathname={pathname} />
                    ))}
                </ul>
            )}
        </div>
    );
}

function NavigationTreeItem({
    item,
    pathname,
}: {
    readonly item: NavigationItem;
    readonly pathname: string;
}) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const listId = useId();
    const attentionId = useId();
    const subItems = item.subItems ?? [];
    const within =
        navigationCurrent(pathname, item.to) ||
        subItems.some(({ to }) => navigationCurrent(pathname, to));
    const [expanded, setExpanded] = useState(within);

    // Arriving on one of its pages opens it; leaving does not close it.
    useEffect(() => {
        if (within) setExpanded(true);
    }, [within]);

    const shownSub = subItems.find(({ to }) => navigationCurrent(pathname, to, { exact: true }));
    let mark: NavigationMark | undefined;
    if (within) {
        mark =
            shownSub === undefined && navigationCurrent(pathname, item.to, { exact: true })
                ? NavigationMark.Page
                : NavigationMark.Within;
    }

    return (
        <li>
            <div className="flex min-w-0 items-center gap-0.5">
                {subItems.length > 0 ? (
                    <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={listId}
                        aria-label={t('workspaceNav.pagesOf', { name: item.label })}
                        onClick={() => setExpanded((was) => !was)}
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-ctl text-muted-foreground transition-colors hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                    >
                        <ChevronRight
                            aria-hidden="true"
                            className={`size-3.5 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
                        />
                    </button>
                ) : (
                    <span aria-hidden="true" className="size-6 shrink-0" />
                )}
                <NavigationLink
                    to={item.to}
                    mark={mark}
                    className={ITEM_LINK}
                    describedBy={item.attention ? attentionId : undefined}
                >
                    {item.tile && (
                        <span
                            aria-hidden="true"
                            className={`inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] font-mono text-[0.625rem] leading-none font-bold ${NAVIGATION_TILE_CLASS[item.tile.tone]}`}
                        >
                            {item.tile.text}
                        </span>
                    )}
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.attention && (
                        <>
                            <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-full bg-warn"
                            />
                            <span id={attentionId} className="sr-only">
                                {item.attention}
                            </span>
                        </>
                    )}
                </NavigationLink>
            </div>
            {subItems.length > 0 && (
                <ul
                    id={listId}
                    hidden={!expanded}
                    className="ms-[2.375rem] mt-0.5 grid gap-0.5 border-s border-line ps-2"
                >
                    {subItems.map((sub) => (
                        <li key={sub.to}>
                            <NavigationLink
                                to={sub.to}
                                mark={sub === shownSub ? NavigationMark.Page : undefined}
                                className={SUB_LINK}
                            >
                                {sub.icon && (
                                    <sub.icon
                                        aria-hidden="true"
                                        className="me-2 size-3.5 shrink-0"
                                    />
                                )}
                                {sub.label}
                            </NavigationLink>
                        </li>
                    ))}
                </ul>
            )}
        </li>
    );
}
