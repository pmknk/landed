import { createContext, useContext, useEffect, type ReactNode } from 'react';
import type { BreadcrumbLevel } from './AppLayout';

/** Sets the shown page's breadcrumb trail; undefined gives the frame's own back. */
type SetPageBreadcrumb = (trail: readonly BreadcrumbLevel[] | undefined) => void;

const PageBreadcrumbContext = createContext<SetPageBreadcrumb | null>(null);

/** Lets the pages inside the workspace frame name their own breadcrumb (`usePageBreadcrumb`). */
export function PageBreadcrumbProvider({
    onChange,
    children,
}: {
    readonly onChange: SetPageBreadcrumb;
    readonly children: ReactNode;
}) {
    return (
        <PageBreadcrumbContext.Provider value={onChange}>{children}</PageBreadcrumbContext.Provider>
    );
}

/**
 * The breadcrumb after the workspace for a page below a workspace page, e.g. "Agents /
 * Reviewer", shown by the workspace frame while the page is shown. Undefined (say while the
 * page loads) leaves the frame's own: the workspace page the path is below.
 */
export function usePageBreadcrumb(trail: readonly BreadcrumbLevel[] | undefined): void {
    const set = useContext(PageBreadcrumbContext);
    // The trail by value, so a new array with the same levels sets nothing again.
    const key = trail === undefined ? '' : JSON.stringify(trail);
    useEffect(() => {
        if (!set) return undefined;
        set(key === '' ? undefined : (JSON.parse(key) as BreadcrumbLevel[]));
        return () => set(undefined);
    }, [key, set]);
}
