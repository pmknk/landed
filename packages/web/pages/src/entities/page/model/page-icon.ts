import type { PageIcon } from '@landed/contracts';
import {
    Activity,
    Bell,
    ChartLine,
    ChartNoAxesColumn,
    Database,
    Gauge,
    ListChecks,
    PanelsTopLeft,
    Rocket,
    Server,
    type LucideIcon,
} from 'lucide-react';

/** Each page icon's drawing. */
export const PAGE_ICON: Record<PageIcon, LucideIcon> = {
    layout: PanelsTopLeft,
    activity: Activity,
    gauge: Gauge,
    chart: ChartLine,
    list: ListChecks,
    rocket: Rocket,
    database: Database,
    server: Server,
    bell: Bell,
    bars: ChartNoAxesColumn,
};

/** The icon a page shows with in the navigation: the nav icon chosen, else page.json's. */
export const navIconOf = (page: {
    icon: PageIcon;
    placements: { navIcon: PageIcon | null };
}): LucideIcon => PAGE_ICON[page.placements.navIcon ?? page.icon];

/** The label a page shows with in the navigation. */
export const navLabelOf = (page: {
    title: string;
    placements: { navLabel: string | null };
}): string => page.placements.navLabel || page.title;
