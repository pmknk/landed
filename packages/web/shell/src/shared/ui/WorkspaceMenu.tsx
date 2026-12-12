import { Link } from '@tanstack/react-router';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { Check, ChevronsUpDown, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NavigationGroup, WORKSPACE_PAGES, type WorkspacePath } from '../config/workspace-pages';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

export interface WorkspaceMenuProps {
    readonly workspaceName: string;
    /** The user's role in it, already in the reader's language. */
    readonly roleLabel: string;
    /** Each page's icon, as the navigation draws it. */
    readonly icons: Record<WorkspacePath, LucideIcon>;
    /** How many of each there are, where cheap to know, e.g. the projects; none is not shown. */
    readonly counts?: Partial<Record<WorkspacePath, number>>;
}

/** The first letter of the workspace's name, for its tile. */
const initialOf = (name: string) => (Array.from(name.trim())[0] ?? '').toLocaleUpperCase();

/** The menu's name of a page, where it differs from the page's own ("All projects"). */
const MENU_LABEL: Partial<Record<WorkspacePath, `workspaceNav.${string}`>> = {
    '/projects': 'workspaceNav.allProjects',
    '/workers': 'workspaceNav.allWorkers',
};

/**
 * The workspace's tile and name at the top of the navigation, a button that opens the workspace
 * menu: the workspace with the person's role, then the pages visited rarely — all projects,
 * repositories, all workers, usage and settings —, each with how many there are when known.
 */
export function WorkspaceMenu({ workspaceName, roleLabel, icons, counts }: WorkspaceMenuProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const pages = WORKSPACE_PAGES.filter(({ group }) => group === NavigationGroup.Menu);
    const tile = (
        <span
            aria-hidden="true"
            className="inline-flex size-[1.375rem] shrink-0 items-center justify-center rounded-sm bg-primary font-mono text-mono-sm leading-none font-bold text-primary-foreground"
        >
            {initialOf(workspaceName)}
        </span>
    );
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                aria-label={t('workspaceNav.workspaceMenu', { name: workspaceName })}
                className="flex min-h-9 w-full min-w-0 items-center gap-[0.5625rem] rounded-ctl px-2 text-start transition-colors duration-150 hover:bg-muted-bg focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent data-[state=open]:bg-muted-bg"
            >
                {tile}
                <span
                    className="min-w-0 flex-1 truncate text-body font-semibold"
                    title={workspaceName}
                >
                    {workspaceName}
                </span>
                <ChevronsUpDown
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground"
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuLabel className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
                    {t('workspaceNav.workspaces')}
                </DropdownMenuLabel>
                <DropdownMenuItem asChild>
                    <Link to="/" className="flex items-center gap-2.5 no-underline">
                        {tile}
                        <span className="min-w-0 flex-1 truncate font-semibold">
                            {workspaceName}
                        </span>
                        <span className="text-caption text-muted-foreground">{roleLabel}</span>
                        <Check aria-hidden="true" className="size-3.5 text-primary" />
                    </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
                    {workspaceName}
                </DropdownMenuLabel>
                {pages.map(({ path, label }) => {
                    const Icon = icons[path];
                    const count = counts?.[path];
                    return (
                        <DropdownMenuItem key={path} asChild>
                            <Link to={path} className="flex items-center gap-2.5 no-underline">
                                <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
                                <span className="min-w-0 flex-1 truncate">
                                    {t(MENU_LABEL[path] ?? label)}
                                </span>
                                {count !== undefined && (
                                    <span className="text-caption text-muted-foreground tabular-nums">
                                        {count}
                                    </span>
                                )}
                            </Link>
                        </DropdownMenuItem>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
