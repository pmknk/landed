import { Link, useRouterState } from '@tanstack/react-router';
import { Button, ResizeHandle, Theme, ThemePreference, useTheme } from '@landed/design-system';
import {
    BookOpen,
    Brain,
    Bot,
    ChartColumn,
    FolderGit2,
    GitBranch,
    House,
    Inbox,
    Layers,
    Menu,
    MessagesSquare,
    Compass,
    Monitor,
    Moon,
    ScrollText,
    Search,
    Settings,
    Sun,
    Workflow,
    FlaskConical,
    PlugZap,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NAVIGATION_GROUPS, WORKSPACE_PAGES, WorkspacePath } from '../config/workspace-pages';
import { COMMON_NAMESPACE } from '../i18n/common-messages';
import { useDesktopBridge, useDesktopUpdate } from '../lib/desktop/desktop-bridge';
import { AccountMenu } from './AccountMenu';
import { CommandPalette, type CommandTarget } from './CommandPalette';
import { DesktopUpdateBanner } from './DesktopUpdateBanner';
import { MainLandmark } from './MainLandmark';
import { navigationCurrent } from './navigation-current';
import { NavigationLink, NavigationMark } from './NavigationLink';
import type { NavigationSection } from './navigation-section';
import { NavigationGroupFold } from './NavigationGroupFold';
import { NavigationSectionList } from './NavigationSectionList';
import { NAVIGATION_WIDTH, useNavigationWidth } from './navigation-width';
import { PageBreadcrumbProvider } from './page-breadcrumb';

/** A level of the breadcrumb after the workspace: its label, linking to `to` unless it is the last. */
export interface BreadcrumbLevel {
    readonly label: string;
    readonly to: string;
}

/**
 * A panel docked at the right or the bottom of the frame by another domain (ADR 0017), e.g.
 * web-assistant's "Ask AI". The node draws itself (fixed to its side); the frame keeps `size`
 * CSS px free on that side so the page is never under it. A size of 0 docks nothing (a
 * floating button only).
 */
export interface AppLayoutDock {
    readonly node: ReactNode;
    readonly side: 'right' | 'bottom';
    readonly size: number;
}

/** A count after a workspace page's name, e.g. the Inbox's open items. */
export interface PageBadge {
    readonly count: number;
    /** What the count means, for screen readers, e.g. "5 open". */
    readonly label: string;
}

export interface AppLayoutProps {
    /** The workspace shown, as plain text at the top of the workspace navigation. */
    readonly workspaceName: string;
    /** The user's role in it, already in the reader's language. */
    readonly roleLabel: string;
    /** The user's name; may be empty, when the account menu shows the email instead. */
    readonly userName: string;
    readonly userEmail: string;
    /**
     * Another domain's actions, the last items of the account menu (ADR 0017): design-system
     * `DropdownMenuItem`s, such as web-auth's Sign out in its menu-item look.
     */
    readonly accountActions?: ReactNode;
    /**
     * The breadcrumb after the workspace, the last level the shown page. Without it, the
     * workspace page by the current path.
     */
    readonly breadcrumb?: readonly BreadcrumbLevel[];
    /** Extra controls at the end of the top bar, before the theme switch. */
    readonly topBarActions?: ReactNode;
    /**
     * Other domains' sections of the navigation, after the "Workspace" group, e.g. web-projects'
     * "Your projects" with each project's pages (ADR 0017). Their items are in "Search or jump
     * to…" too.
     */
    readonly navigationSections?: readonly NavigationSection[];
    /** A card at the bottom of the navigation, above the account button. */
    readonly navigationFooter?: ReactNode;
    /**
     * Counts after workspace pages' names, filled by another domain (ADR 0017), e.g. the
     * Inbox's open items; a count of 0 is not shown.
     */
    readonly pageBadges?: Partial<Record<WorkspacePath, PageBadge>>;
    /** Another domain's docked panel, outside the page's `main`. */
    readonly dock?: AppLayoutDock;
    /** The page, drawn in the panel's `main`. */
    readonly children: ReactNode;
}

/** The icon before each page's name in the "Workspace" group. */
const PAGE_ICON: Record<WorkspacePath, LucideIcon> = {
    [WorkspacePath.Home]: House,
    [WorkspacePath.Inbox]: Inbox,
    [WorkspacePath.Chats]: MessagesSquare,
    [WorkspacePath.Conductor]: Compass,
    [WorkspacePath.Projects]: FolderGit2,
    [WorkspacePath.Agents]: Bot,
    [WorkspacePath.Skills]: BookOpen,
    [WorkspacePath.Instructions]: ScrollText,
    [WorkspacePath.Blocks]: Layers,
    [WorkspacePath.Memory]: Brain,
    [WorkspacePath.Flows]: Workflow,
    [WorkspacePath.McpServers]: PlugZap,
    [WorkspacePath.Tests]: FlaskConical,
    [WorkspacePath.Workers]: Monitor,
    [WorkspacePath.Repositories]: GitBranch,
    [WorkspacePath.Usage]: ChartColumn,
    [WorkspacePath.Settings]: Settings,
};

/** The workspace pages whose link is current only on the page itself, not on the pages below it. */
const EXACT_PAGES: readonly WorkspacePath[] = [WorkspacePath.Home];

/**
 * A link of the workspace navigation, sized and coloured like Linear's sidebar: 32px, a 16px
 * muted icon, a 13px medium label in a softer text colour, cut with an ellipsis when long. The
 * current one sits on a `muted-bg` fill in the full text colour; in forced colours it keeps a
 * 1px outline.
 */
const PAGE_LINK = [
    'flex min-h-8 min-w-0 items-center gap-2.5 rounded-ctl px-2 py-1 text-body font-medium text-text-2 no-underline transition-[background-color,color] duration-150 hover:bg-muted-bg hover:text-foreground',
    '[&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground [&>svg]:transition-colors hover:[&>svg]:text-foreground',
    'aria-[current=page]:bg-muted-bg aria-[current=page]:text-foreground aria-[current=page]:[&>svg]:text-foreground',
    'aria-[current=true]:bg-muted-bg aria-[current=true]:text-foreground aria-[current=true]:[&>svg]:text-foreground',
    'forced-colors:aria-[current=page]:outline forced-colors:aria-[current=page]:-outline-offset-1',
].join(' ');

/**
 * A level of the breadcrumb before the shown page: muted text, the text colour on hover. The
 * router would mark it current only on the page it leads to, which is never the shown one.
 */
const CRUMB_LINK =
    'inline-flex min-h-6 min-w-0 items-center text-muted-foreground no-underline transition-colors hover:text-foreground';

/**
 * A page with a `FILLS_FRAME` element where the navigation sits beside it (51.25rem and up), or
 * a `FILLS_FRAME_FROM_LG` one on wide windows (lg): the frame is exactly `--frame-h` high (its
 * page row may shrink below its content), `main` a flex column that scrolls inside itself when
 * the page cannot fit, and the page's wrapper takes all of `main`'s height.
 */
const FILLED_FRAME =
    'min-[51.25rem]:has-[main_[data-fills-frame=beside-nav]]:h-(--frame-h) min-[51.25rem]:has-[main_[data-fills-frame=beside-nav]]:grid-rows-[auto_minmax(0,1fr)] lg:has-[main_[data-fills-frame]]:h-(--frame-h) lg:has-[main_[data-fills-frame]]:grid-rows-[auto_minmax(0,1fr)]';
const FILLED_MAIN =
    'min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:flex min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:min-h-0 min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:flex-col min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:overflow-y-auto lg:has-[[data-fills-frame]]:flex lg:has-[[data-fills-frame]]:min-h-0 lg:has-[[data-fills-frame]]:flex-col lg:has-[[data-fills-frame]]:overflow-y-auto';
const FILLED_PAGE =
    'min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:flex min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:min-h-0 min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:flex-1 min-[51.25rem]:has-[[data-fills-frame=beside-nav]]:flex-col lg:has-[[data-fills-frame]]:flex lg:has-[[data-fills-frame]]:min-h-0 lg:has-[[data-fills-frame]]:flex-1 lg:has-[[data-fills-frame]]:flex-col';

/** The first letter of the workspace's name, for its tile. */
const initialOf = (name: string) => (Array.from(name.trim())[0] ?? '').toLocaleUpperCase();

/**
 * The workspace frame, on the `surface` ground: the workspace navigation — the workspace's tile
 * and name, "Search or jump to…" (⌘K / Ctrl+K), the everyday pages, the Library (Agents,
 * Skills, Instructions, Memory, Blocks, Flows) and the Workspace group (Projects, Repositories,
 * Workers, Usage, Settings; the shown one marked `aria-current="page"`, every one but Home also
 * on the pages below them), other domains' sections (`navigationSections`) and the account
 * menu at the bottom —, a 48px top bar with the
 * breadcrumb "<workspace> / <page>" (the `breadcrumb` trail, else the one the shown page sets
 * with `usePageBreadcrumb`, else the page from `WORKSPACE_PAGES` the current path is or is
 * below), every level but the last a link, and the theme switch; and the page in
 * a bordered panel holding the page's only `main`, entering anew on each path; a page with a
 * `FILLS_FRAME` element fills the window's height instead of scrolling it wherever the
 * navigation sits beside the page (`FILLS_FRAME_FROM_LG`: on wide windows). Below 820 CSS px the
 * navigation is hidden behind "Menu", at the start of the top bar, and, opened, sits
 * between the bar and the page. Presentational: the route passes what it shows and fills
 * `accountActions` (ADR 0017). Its route sets `staticData.ownLandmarks`, so the root layout's
 * skip link reaches this `main`.
 */
export function AppLayout({
    workspaceName,
    roleLabel,
    userName,
    userEmail,
    accountActions,
    breadcrumb,
    topBarActions,
    navigationSections,
    navigationFooter,
    pageBadges,
    dock,
    children,
}: AppLayoutProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const navigationId = useId();
    const [open, setOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const navigationWidth = useNavigationWidth();
    const [pageTrail, setPageTrail] = useState<readonly BreadcrumbLevel[] | undefined>();
    // Landed Desktop: "Local" by the workspace's name, and its update banner over the frame.
    const desktop = useDesktopBridge() !== null;
    const update = useDesktopUpdate();
    const [updateLater, setUpdateLater] = useState(false);
    const updateShown =
        update !== null && !updateLater && (update.state === 'ready' || update.state === 'manual');
    // The path of the page on screen: the deepest rendered match's, not `location`, which moves
    // as soon as a navigation starts, while the previous page is still rendered. Keying the
    // page by `location` remounted the previous page under the new key for the frames until
    // the new one was ready, replaying its entrance from transparent: the screen blinked.
    const pathname = useRouterState({
        select: (state) => state.matches.at(-1)?.pathname ?? state.location.pathname,
    });

    // ⌘K / Ctrl+K opens "Search or jump to…" from anywhere in the workspace.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                setSearchOpen((wasOpen) => !wasOpen);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    // A link followed in the narrow layout's open navigation closes it, so the page shows.
    useEffect(() => setOpen(false), [pathname]);

    const shownPath = pathname.replace(/\/+$/, '') || WorkspacePath.Home;
    // The workspace page shown, or the one the shown page is below (`/agents/…`).
    const page =
        WORKSPACE_PAGES.find(({ path }) => path === shownPath) ??
        WORKSPACE_PAGES.find(
            ({ path }) => path !== WorkspacePath.Home && navigationCurrent(shownPath, path),
        );
    const trail: readonly BreadcrumbLevel[] =
        breadcrumb ?? pageTrail ?? (page ? [{ label: t(page.label), to: page.path }] : []);

    // Everything the navigation links to, for "Search or jump to…".
    const commandTargets = useMemo<CommandTarget[]>(
        () => [
            ...WORKSPACE_PAGES.map(({ path, label }) => ({
                label: t(label),
                to: path,
                icon: PAGE_ICON[path],
                group: workspaceName,
            })),
            ...(navigationSections ?? []).flatMap(({ heading, items }) =>
                items.map(({ label, to }) => ({ label, to, icon: FolderGit2, group: heading })),
            ),
        ],
        [t, workspaceName, navigationSections],
    );

    // One grid, in the reading order: "Menu", the navigation, the top bar, the page. Narrow:
    // "Menu" and the top bar share the first row, the navigation and the page follow. Wide:
    // the navigation fills the first column, the top bar and the page the second.
    const dockStyle = {
        '--dock-right': `${dock?.side === 'right' ? dock.size : 0}px`,
        '--dock-bottom': `${dock?.side === 'bottom' ? dock.size : 0}px`,
        '--nav-w': `${navigationWidth.width}px`,
        '--banner-h': updateShown ? '2.75rem' : '0px',
    } as CSSProperties;
    return (
        <div
            style={dockStyle}
            className="pe-(--dock-right) pb-(--dock-bottom) [--frame-h:calc(100dvh-var(--dock-bottom)-var(--banner-h))]"
        >
            {updateShown && (
                <DesktopUpdateBanner update={update} onLater={() => setUpdateLater(true)} />
            )}
            <div
                className={`grid min-h-(--frame-h) grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_auto_1fr] bg-surface px-2 pb-2 min-[51.25rem]:grid-cols-[var(--nav-w)_minmax(0,1fr)] min-[51.25rem]:grid-rows-[auto_1fr] min-[51.25rem]:p-0 ${FILLED_FRAME}`}
            >
                <div className="col-start-1 row-start-1 flex min-h-12 items-center pe-2 min-[51.25rem]:hidden">
                    <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={open}
                        aria-controls={navigationId}
                        onClick={() => setOpen((wasOpen) => !wasOpen)}
                    >
                        <Menu aria-hidden="true" />
                        {t('workspaceNav.menu')}
                    </Button>
                </div>
                {/* The navigation's resizable edge, over its end, outside its scroll. */}
                <div className="pointer-events-none sticky top-0 col-start-1 row-span-2 row-start-1 hidden h-(--frame-h) min-[51.25rem]:block">
                    <ResizeHandle
                        edge="end"
                        value={navigationWidth.width}
                        min={NAVIGATION_WIDTH.min}
                        max={NAVIGATION_WIDTH.max}
                        step={NAVIGATION_WIDTH.step}
                        onChange={navigationWidth.change}
                        onReset={navigationWidth.reset}
                        label={t('workspaceNav.resize')}
                        className="pointer-events-auto"
                    />
                </div>
                <nav
                    id={navigationId}
                    aria-label={t('workspaceNav.label')}
                    className={`${open ? 'flex' : 'hidden'} col-span-2 row-start-2 min-w-0 flex-col gap-[1.125rem] pb-2 min-[51.25rem]:sticky min-[51.25rem]:top-0 min-[51.25rem]:col-span-1 min-[51.25rem]:col-start-1 min-[51.25rem]:row-span-2 min-[51.25rem]:row-start-1 min-[51.25rem]:flex min-[51.25rem]:h-(--frame-h) min-[51.25rem]:overflow-x-hidden min-[51.25rem]:overflow-y-auto min-[51.25rem]:pt-2.5 min-[51.25rem]:pe-2.5 min-[51.25rem]:pb-3 min-[51.25rem]:ps-3.5`}
                >
                    <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                        <div className="flex min-h-9 min-w-0 items-center gap-[0.5625rem] px-2">
                            <span
                                aria-hidden="true"
                                className="inline-flex size-[1.375rem] shrink-0 items-center justify-center rounded-sm bg-primary font-mono text-mono-sm leading-none font-bold text-primary-foreground"
                            >
                                {initialOf(workspaceName)}
                            </span>
                            <span
                                className="min-w-0 flex-1 truncate text-body font-semibold"
                                title={workspaceName}
                            >
                                {workspaceName}
                            </span>
                            {desktop && (
                                <span
                                    title={t('desktop.localLabel')}
                                    className="shrink-0 rounded-sm bg-info-bg px-1.5 font-mono text-[0.625rem] leading-4 font-bold tracking-[0.06em] text-info-text uppercase"
                                >
                                    {t('desktop.local')}
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-keyshortcuts="Meta+K Control+K"
                            onClick={() => setSearchOpen(true)}
                            className="flex h-[1.875rem] min-w-0 items-center gap-2 rounded-ctl border border-line bg-background px-2 text-start text-small text-muted-foreground transition-[border-color,color,box-shadow] duration-200 hover:border-line-3 hover:text-text-2 focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                        >
                            <Search aria-hidden="true" className="size-3.5 shrink-0" />
                            <span className="min-w-0 flex-1 truncate">
                                {t('workspaceNav.search')}
                            </span>
                            <kbd
                                aria-hidden="true"
                                className="shrink-0 rounded-[4px] border border-line-2 px-[0.3125rem] font-mono text-[0.625rem] leading-4 text-muted-foreground"
                            >
                                ⌘K
                            </kbd>
                        </button>
                    </div>
                    <div className="grid gap-3">
                        <h2 className="sr-only">{t('workspaceNav.label')}</h2>
                        {NAVIGATION_GROUPS.map((group) => {
                            const pages = WORKSPACE_PAGES.filter((one) => one.group === group.id);
                            const list = (
                                <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                                    {pages.map(({ path, label }) => {
                                        const Icon = PAGE_ICON[path];
                                        const badge = pageBadges?.[path];
                                        const exact = EXACT_PAGES.includes(path);
                                        const mark = navigationCurrent(pathname, path, { exact })
                                            ? navigationCurrent(pathname, path, { exact: true })
                                                ? NavigationMark.Page
                                                : NavigationMark.Within
                                            : undefined;
                                        return (
                                            <li key={path}>
                                                <NavigationLink
                                                    to={path}
                                                    mark={mark}
                                                    className={PAGE_LINK}
                                                >
                                                    <Icon aria-hidden="true" />
                                                    <span className="min-w-0 flex-1 truncate">
                                                        {t(label)}
                                                    </span>
                                                    {badge !== undefined && badge.count > 0 && (
                                                        <>
                                                            <span
                                                                aria-hidden="true"
                                                                className="inline-flex h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[0.6875rem] leading-none font-semibold text-primary-foreground tabular-nums forced-colors:border forced-colors:border-[CanvasText]"
                                                            >
                                                                {badge.count}
                                                            </span>
                                                            <span className="sr-only">
                                                                , {badge.label}
                                                            </span>
                                                        </>
                                                    )}
                                                </NavigationLink>
                                            </li>
                                        );
                                    })}
                                </ul>
                            );
                            return group.label === null ? (
                                <div key={group.id}>{list}</div>
                            ) : (
                                <NavigationGroupFold
                                    key={group.id}
                                    id={group.id}
                                    label={t(group.label)}
                                    within={pages.some(({ path }) =>
                                        navigationCurrent(pathname, path),
                                    )}
                                >
                                    {list}
                                </NavigationGroupFold>
                            );
                        })}
                    </div>
                    {navigationSections?.map((section) => (
                        <NavigationSectionList
                            key={section.id}
                            section={section}
                            pathname={pathname}
                        />
                    ))}
                    <div className="mt-auto grid gap-2.5">
                        {navigationFooter}
                        <AccountMenu
                            userName={userName}
                            userEmail={userEmail}
                            roleLabel={
                                desktop && roleLabel !== ''
                                    ? t('desktop.thisComputer', { role: roleLabel })
                                    : roleLabel
                            }
                            accountActions={accountActions}
                        />
                    </div>
                </nav>
                <div className="col-start-2 row-start-1 flex min-h-12 min-w-0 items-center gap-3 py-2 min-[51.25rem]:ps-2 min-[51.25rem]:pe-4">
                    <nav aria-label={t('breadcrumb')} className="min-w-0 flex-1">
                        <ol className="flex flex-wrap items-center gap-x-2 text-body">
                            <li className="min-w-0 [overflow-wrap:anywhere]">
                                {trail.length > 0 && shownPath !== WorkspacePath.Home ? (
                                    <Link
                                        to={WorkspacePath.Home}
                                        activeOptions={{ exact: true }}
                                        className={CRUMB_LINK}
                                    >
                                        {workspaceName}
                                    </Link>
                                ) : (
                                    <span className="font-medium text-foreground">
                                        {workspaceName}
                                    </span>
                                )}
                            </li>
                            {trail.map(({ label, to }, index) => (
                                <li
                                    key={to}
                                    className="flex min-w-0 gap-x-2 [overflow-wrap:anywhere]"
                                >
                                    <span aria-hidden="true" className="text-faint">
                                        /
                                    </span>
                                    {index < trail.length - 1 ? (
                                        <Link
                                            to={to}
                                            activeOptions={{ exact: true }}
                                            className={CRUMB_LINK}
                                        >
                                            {label}
                                        </Link>
                                    ) : (
                                        <span aria-current="page" className="min-w-0 font-medium">
                                            {label}
                                        </span>
                                    )}
                                </li>
                            ))}
                        </ol>
                    </nav>
                    <div className="flex shrink-0 items-center gap-1.5">
                        {topBarActions}
                        <TopBarThemeSwitch />
                    </div>
                </div>
                <MainLandmark
                    className={`col-span-2 row-start-3 min-w-0 rounded-[0.875rem] border border-line bg-background p-4 min-[51.25rem]:col-span-1 min-[51.25rem]:col-start-2 min-[51.25rem]:row-start-2 min-[51.25rem]:mb-2 min-[51.25rem]:me-2 min-[51.25rem]:px-8 min-[51.25rem]:pt-7 min-[51.25rem]:pb-10 ${FILLED_MAIN}`}
                >
                    {/* Keyed by the path, so each page arrives with its entrance (motion.css). */}
                    <div key={pathname} className={`m-page ${FILLED_PAGE}`}>
                        <PageBreadcrumbProvider onChange={setPageTrail}>
                            {children}
                        </PageBreadcrumbProvider>
                    </div>
                </MainLandmark>
                <CommandPalette
                    open={searchOpen}
                    onOpenChange={setSearchOpen}
                    targets={commandTargets}
                />
            </div>
            {dock?.node}
        </div>
    );
}

/**
 * The top bar's theme switch: one press toggles dark and light (the account menu also offers
 * System). The sun and the moon turn into each other.
 */
function TopBarThemeSwitch() {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const { theme, setPreference } = useTheme();
    const dark = theme === Theme.Dark;
    return (
        <button
            type="button"
            aria-label={t(dark ? 'theme.switchToLight' : 'theme.switchToDark')}
            onClick={() => setPreference(dark ? ThemePreference.Light : ThemePreference.Dark)}
            className="relative inline-flex size-8 items-center justify-center rounded-ctl text-text-2 transition-colors duration-150 hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent [&>svg]:absolute [&>svg]:size-4 [&>svg]:transition-[transform,opacity] [&>svg]:duration-500 [&>svg]:ease-(--spring)"
        >
            <Sun
                aria-hidden="true"
                className={dark ? 'rotate-0 opacity-100' : '-rotate-90 scale-50 opacity-0'}
            />
            <Moon
                aria-hidden="true"
                className={dark ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 opacity-100'}
            />
        </button>
    );
}
