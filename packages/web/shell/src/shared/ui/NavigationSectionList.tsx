import { ChevronRight } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';
import { navigationCurrent } from './navigation-current';
import { NavigationGroupFold } from './NavigationGroupFold';
import { NavigationLink, NavigationMark } from './NavigationLink';
import {
    NAVIGATION_TILE_CLASS,
    NavigationItemStatus,
    type NavigationItem,
    type NavigationSection,
} from './navigation-section';

/** Where the items a person opened are kept, so the navigation looks the same after a reload. */
const EXPANDED_KEY = 'landed.navigation.expanded';

function readExpanded(): Record<string, boolean> {
    try {
        const raw = window.localStorage.getItem(EXPANDED_KEY);
        const value: unknown = raw ? JSON.parse(raw) : {};
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
        return Object.fromEntries(
            Object.entries(value).filter(
                (entry): entry is [string, boolean] => typeof entry[1] === 'boolean',
            ),
        );
    } catch {
        return {};
    }
}

function writeExpanded(key: string, expanded: boolean): void {
    try {
        const all = readExpanded();
        all[key] = expanded;
        window.localStorage.setItem(EXPANDED_KEY, JSON.stringify(all));
    } catch {
        // Storage may be off; the item then stays as it is for this page only.
    }
}

/** A flat item with an icon, e.g. a page pinned to the workspace: like a workspace page's link. */
const FLAT_LINK = [
    'flex min-h-8 min-w-0 flex-1 items-center gap-2.5 rounded-ctl px-2 py-1 text-body font-medium text-text-2 no-underline transition-[background-color,color] duration-150 hover:bg-muted-bg hover:text-foreground',
    '[&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground',
    'aria-[current=page]:bg-muted-bg aria-[current=page]:text-foreground',
    'forced-colors:aria-[current=page]:outline forced-colors:aria-[current=page]:-outline-offset-1',
].join(' ');

/** An item's link: like the "Workspace" group's, bolder while the shown page is below it. */
const ITEM_LINK = [
    'flex min-h-8 min-w-0 flex-1 items-center gap-2.5 rounded-ctl px-1.5 py-1 text-body font-medium text-text-2 no-underline transition-[background-color,color] duration-150 hover:bg-muted-bg hover:text-foreground',
    'aria-[current=page]:bg-muted-bg aria-[current=page]:text-foreground',
    'aria-[current=true]:font-semibold aria-[current=true]:text-foreground',
    'forced-colors:aria-[current=page]:outline forced-colors:aria-[current=page]:-outline-offset-1',
].join(' ');

/** A page below an item: smaller, on a line; the shown one on a fill with a bar on its edge. */
const SUB_LINK = [
    'relative flex min-h-7 min-w-0 items-center rounded-ctl px-2 text-small font-medium text-muted-foreground no-underline transition-[background-color,color] duration-150 hover:bg-muted-bg hover:text-foreground',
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
    if (section.hideWhenEmpty && section.items.length === 0) return null;
    return <SectionList section={section} pathname={pathname} />;
}

function SectionList({ section, pathname }: NavigationSectionListProps) {
    const within = section.items.some(
        (item) =>
            navigationCurrent(pathname, item.to) ||
            (item.subItems ?? []).some(({ to }) => navigationCurrent(pathname, to)),
    );
    return (
        <NavigationGroupFold
            id={`section-${section.id}`}
            label={section.heading}
            within={within}
            action={section.action}
        >
            {section.items.length > 0 && (
                <ul aria-label={section.heading} className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                    {section.items.map((item) => (
                        <NavigationTreeItem
                            key={item.id}
                            sectionId={section.id}
                            item={item}
                            pathname={pathname}
                        />
                    ))}
                </ul>
            )}
            {section.footer && (
                <NavigationLink
                    to={section.footer.to}
                    mark={
                        navigationCurrent(pathname, section.footer.to, { exact: true })
                            ? NavigationMark.Page
                            : undefined
                    }
                    className="ms-[1.625rem] mt-0.5 flex min-h-7 items-center gap-2 rounded-ctl px-1.5 text-small font-medium text-muted-foreground no-underline transition-colors hover:bg-muted-bg hover:text-foreground aria-[current=page]:bg-muted-bg aria-[current=page]:text-foreground"
                >
                    <span className="min-w-0 flex-1 truncate">{section.footer.label}</span>
                    {section.footer.count !== undefined && (
                        <span className="text-caption text-faint tabular-nums">
                            {section.footer.count}
                        </span>
                    )}
                </NavigationLink>
            )}
        </NavigationGroupFold>
    );
}

function NavigationTreeItem({
    sectionId,
    item,
    pathname,
}: {
    readonly sectionId: string;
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
    const storageKey = `${sectionId}:${item.id}`;
    const [expanded, setExpanded] = useState(() => within || readExpanded()[storageKey] === true);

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

    if (item.icon && subItems.length === 0) {
        const Icon = item.icon;
        return (
            <li className="flex min-w-0">
                <NavigationLink
                    to={item.to}
                    mark={navigationCurrent(pathname, item.to) ? NavigationMark.Page : undefined}
                    className={FLAT_LINK}
                >
                    <Icon aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                </NavigationLink>
            </li>
        );
    }

    const offline = item.status === NavigationItemStatus.Offline;
    return (
        <li>
            <div className="flex min-w-0 items-center gap-0.5">
                {subItems.length > 0 ? (
                    <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={listId}
                        aria-label={t('workspaceNav.pagesOf', { name: item.label })}
                        onClick={() => {
                            writeExpanded(storageKey, !expanded);
                            setExpanded(!expanded);
                        }}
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
                    {item.status && (
                        <span
                            aria-hidden="true"
                            className={`inline-flex size-5 shrink-0 items-center justify-center`}
                        >
                            <span
                                className={`size-2 rounded-full ${offline ? 'border-[1.5px] border-faint' : 'bg-ok'}`}
                            />
                        </span>
                    )}
                    <span
                        className={`min-w-0 flex-1 truncate ${offline ? 'text-muted-foreground' : ''}`}
                    >
                        {item.label}
                    </span>
                    {item.note && (
                        <span className="shrink-0 text-caption font-normal text-faint">
                            {item.note}
                        </span>
                    )}
                    {item.activity && (
                        <span
                            title={item.activity}
                            className="relative inline-flex size-2 shrink-0"
                        >
                            <span
                                aria-hidden="true"
                                className="absolute inset-0 rounded-full bg-primary opacity-60 motion-safe:animate-ping"
                            />
                            <span
                                aria-hidden="true"
                                className="relative size-2 rounded-full bg-primary"
                            />
                            <span className="sr-only">, {item.activity}</span>
                        </span>
                    )}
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
                        <li key={`${sub.to}:${sub.label}`}>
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
                                <span className="min-w-0 flex-1 truncate">{sub.label}</span>
                                {sub.count !== undefined && sub.count > 0 && (
                                    <span className="ms-2 text-caption text-faint tabular-nums">
                                        {sub.count}
                                    </span>
                                )}
                            </NavigationLink>
                        </li>
                    ))}
                </ul>
            )}
        </li>
    );
}
