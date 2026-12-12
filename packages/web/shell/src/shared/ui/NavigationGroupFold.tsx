import { ChevronRight } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

/** Where the folded groups are kept, so the navigation looks the same after a reload. */
const FOLDED_KEY = 'landed.navigation.folded';

function readFolded(): Set<string> {
    try {
        const raw = window.localStorage.getItem(FOLDED_KEY);
        const list: unknown = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(list) ? list.filter((one) => typeof one === 'string') : []);
    } catch {
        return new Set();
    }
}

function writeFolded(id: string, folded: boolean): void {
    try {
        const all = readFolded();
        if (folded) all.add(id);
        else all.delete(id);
        window.localStorage.setItem(FOLDED_KEY, JSON.stringify([...all]));
    } catch {
        // Storage may be off; the group then folds for this page only.
    }
}

export interface NavigationGroupFoldProps {
    /** Stable, for the folded state kept between visits. */
    readonly id: string;
    readonly label: string;
    /** Whether the shown page is one of the group's: such a group opens by itself. */
    readonly within: boolean;
    /** A control at the end of the heading's row, e.g. "New project". */
    readonly action?: ReactNode;
    readonly children: ReactNode;
}

/**
 * A group of the workspace navigation under a light heading: small muted text that folds and
 * unfolds the group, with a chevron that shows on hover and focus. A folded group remembers it;
 * arriving on one of its pages unfolds it.
 */
export function NavigationGroupFold({
    id,
    label,
    within,
    action,
    children,
}: NavigationGroupFoldProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const listId = useId();
    const [open, setOpen] = useState(() => within || !readFolded().has(id));

    useEffect(() => {
        if (within) setOpen(true);
    }, [within]);

    return (
        <div className="grid gap-0.5">
            <div className="flex min-h-6 items-center justify-between gap-2">
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={listId}
                    aria-label={t(open ? 'workspaceNav.fold' : 'workspaceNav.unfold', {
                        name: label,
                    })}
                    onClick={() => {
                        setOpen(!open);
                        writeFolded(id, open);
                    }}
                    className="group flex min-h-6 items-center gap-1 rounded-ctl px-2 text-start text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase transition-colors hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                >
                    <span>{label}</span>
                    <ChevronRight
                        aria-hidden="true"
                        className={`size-3 transition-[transform,opacity] duration-200 ${open ? 'rotate-90 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100' : 'opacity-100'}`}
                    />
                </button>
                {action}
            </div>
            <div id={listId} hidden={!open}>
                {children}
            </div>
        </div>
    );
}
