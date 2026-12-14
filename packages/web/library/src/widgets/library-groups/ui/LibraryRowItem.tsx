import { Badge, Button } from '@landed/design-system';
import { ExternalLink, Pin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { NAME_LINK, type LibraryRow } from '../model/library-group';
import { Highlight } from './Highlight';
import { SourceChip } from './SourceChip';

export interface LibraryRowItemProps {
    readonly row: LibraryRow;
    /** The search, lowercase; its matches are marked. */
    readonly needle: string;
}

/**
 * One item as a row: its tile, its name (the link that opens it) with a kind chip, a "project
 * memory" pin or a muted hint, one line of what it is for; then its chips, where it comes from
 * and a muted note. Its buttons show on hover and while focus is in the row (always on touch
 * screens), in the note's place.
 */
export function LibraryRowItem({ row, needle }: LibraryRowItemProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <li className="group/row flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 transition-colors duration-100 focus-within:bg-muted-bg/60 hover:bg-muted-bg/60">
            {row.icon}
            <div className="flex min-w-[min(16rem,100%)] flex-1 flex-col gap-0.5">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span
                        className={`${row.mono ? 'font-mono text-mono-sm font-semibold' : 'font-semibold'} [overflow-wrap:anywhere]`}
                    >
                        {row.link(<Highlight text={row.name} needle={needle} />, {
                            className: NAME_LINK,
                        })}
                    </span>
                    {row.pinned && (
                        <span className="inline-flex items-center gap-1 text-caption text-warn-text">
                            <Pin aria-hidden="true" className="size-3" strokeWidth={2} />
                            {t('groups.projectMemory')}
                        </span>
                    )}
                    {row.typeChip && <Badge className="border-line">{row.typeChip}</Badge>}
                    {row.hint && (
                        <span
                            className={`${row.mono ? 'font-mono text-mono-sm' : 'text-small'} text-muted-foreground [overflow-wrap:anywhere]`}
                        >
                            {row.hint}
                        </span>
                    )}
                </div>
                {row.description && (
                    <p className="line-clamp-1 text-small text-muted-foreground">
                        <Highlight text={row.description} needle={needle} />
                    </p>
                )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5 max-sm:w-full max-sm:justify-start">
                {row.chips}
                <SourceChip source={row.source} />
                {row.meta !== undefined && row.meta !== null && (
                    <span className="ms-1 text-small text-muted-foreground group-focus-within/row:hidden group-hover/row:hidden [@media(hover:none)]:hidden">
                        {row.meta}
                    </span>
                )}
                <div className="ms-1 hidden items-center gap-1.5 group-focus-within/row:flex group-hover/row:flex [@media(hover:none)]:flex">
                    <Button asChild variant="secondary" size="sm">
                        {row.link(
                            <>
                                <ExternalLink aria-hidden="true" className="size-3.5!" />
                                {t('groups.open')}
                            </>,
                            { 'aria-label': t('groups.openLabel', { name: row.name }) },
                        )}
                    </Button>
                    {row.actions}
                </div>
            </div>
        </li>
    );
}
