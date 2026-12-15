import { Button, Input } from '@landed/design-system';
import { COMMON_NAMESPACE, useStepwiseCount } from '@landed/web-shell';
import {
    BookOpen,
    ChevronDown,
    ChevronRight,
    GitBranch,
    Laptop,
    RefreshCw,
    Search,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { relativeTime } from '../../../shared/lib/relative-time';
import {
    FOLD_OVER,
    LIBRARY_SECTIONS,
    orderedRows,
    rowMatches,
    SHOWN_FOLDED,
    type LibraryGroup,
    type LibraryPage,
    type LibraryRow,
    type LibrarySection,
} from '../model/library-group';
import { useGroupFolds, type GroupFolds } from '../model/useGroupFolds';
import { LibraryRowItem } from './LibraryRowItem';

/** What a page says about its items. */
export interface LibraryGroupsTexts {
    /** The search's label and placeholder: "Search instructions". */
    readonly search: string;
    /** After each section's name: "the workspace's own · editable". */
    readonly notes: Readonly<Record<LibrarySection, string>>;
    /** "Show all 14 instructions". */
    readonly showAll: (count: number) => string;
}

export interface LibraryGroupsProps {
    readonly page: LibraryPage;
    readonly texts: LibraryGroupsTexts;
    /** The workspace's own items; undefined while they load. */
    readonly landed: readonly LibraryRow[] | undefined;
    /** One group per repository; undefined while they load. */
    readonly repositories: readonly LibraryGroup[] | undefined;
    /** One group per worker; undefined while they load. */
    readonly machines: readonly LibraryGroup[] | undefined;
    /** What an empty section shows instead (the `EmptyInset`s). */
    readonly empty: Readonly<Record<LibrarySection, ReactNode>>;
}

const SECTION_ICON = { landed: BookOpen, repositories: GitBranch, machines: Laptop } as const;

/** The id of a section's heading; one grouped list is on a page. */
export const sectionHeadingId = (section: LibrarySection): string => `library-section-${section}`;

/** Re-renders every minute, for "read 8 min ago". */
function useNow(): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);
    return now;
}

/**
 * A library page's items grouped by where they come from, in a fixed order: **Landed** (the
 * workspace's own), **Repositories** (a foldable group per repository) and **Machines** (one
 * per worker). Above them a search and a jump link per section with its count (items for
 * Landed, groups for the others). A search looks in every group, folded or not, keeps the
 * headings, hides what has no match and says which sections it hid. A group with more than 8
 * items shows its first 6 and "Show all N"; folds and "Show all" are remembered per page on
 * this computer.
 */
export function LibraryGroups({
    page,
    texts,
    landed,
    repositories,
    machines,
    empty,
}: LibraryGroupsProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    const searchId = useId();
    const folds = useGroupFolds(page);
    const [query, setQuery] = useState('');
    const needle = query.trim().toLowerCase();
    const searching = needle !== '';
    const headingRefs = useRef<Partial<Record<LibrarySection, HTMLHeadingElement | null>>>({});

    const landedShown = (landed ?? []).filter((row) => rowMatches(row, needle));
    // A long library opens with its first rows and draws the rest just after.
    const landedDrawn = useStepwiseCount(landedShown.length);
    const groupsShown = (groups: readonly LibraryGroup[] | undefined) =>
        (groups ?? [])
            .map((group) => ({
                group,
                rows: orderedRows(group.rows.filter((row) => rowMatches(row, needle))),
            }))
            .filter(({ rows }) => !searching || rows.length > 0);
    const repoShown = groupsShown(repositories);
    const machineShown = groupsShown(machines);
    const counts: Record<LibrarySection, number> = {
        landed: searching ? landedShown.length : (landed?.length ?? 0),
        repositories: repoShown.length,
        machines: machineShown.length,
    };
    const matches =
        landedShown.length +
        [...repoShown, ...machineShown].reduce((sum, { rows }) => sum + rows.length, 0);
    const hidden = searching ? LIBRARY_SECTIONS.filter((section) => counts[section] === 0) : [];
    const loading = landed === undefined;

    const headingId = sectionHeadingId;
    const jumpTo = (section: LibrarySection) => {
        const heading = headingRefs.current[section];
        heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        heading?.focus({ preventScroll: true });
    };

    function sectionBody(section: LibrarySection): ReactNode {
        if (section === 'landed') {
            if (landedShown.length === 0) return searching ? null : empty.landed;
            return (
                <ul
                    aria-labelledby={headingId(section)}
                    className="divide-y divide-line overflow-hidden rounded-panel border border-line bg-background"
                >
                    {landedShown.slice(0, landedDrawn).map((row) => (
                        <LibraryRowItem key={row.key} row={row} needle={needle} />
                    ))}
                </ul>
            );
        }
        const shown = section === 'repositories' ? repoShown : machineShown;
        if ((section === 'repositories' ? repositories : machines) === undefined) {
            return <span aria-hidden="true" className="m-skel h-12 w-full rounded-box" />;
        }
        if (shown.length === 0) return searching ? null : empty[section];
        return (
            <div className="flex flex-col gap-2.5">
                {shown.map(({ group, rows }) => (
                    <GroupBox
                        key={group.key}
                        group={group}
                        rows={rows}
                        needle={needle}
                        folds={folds}
                        showAll={texts.showAll}
                    />
                ))}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-3 border-b border-line pb-5">
                <div className="relative min-w-56 flex-1 sm:max-w-80">
                    <label htmlFor={searchId} className="sr-only">
                        {texts.search}
                    </label>
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        id={searchId}
                        type="search"
                        value={query}
                        placeholder={texts.search}
                        autoComplete="off"
                        className="ps-8"
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>
                <span aria-hidden="true" className="hidden h-6 w-px bg-line sm:block" />
                <nav aria-label={t('groups.jump')}>
                    <ul className="flex flex-wrap gap-2">
                        {LIBRARY_SECTIONS.map((section) => (
                            <li key={section}>
                                <button
                                    type="button"
                                    disabled={loading}
                                    onClick={() => jumpTo(section)}
                                    className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-background px-3 text-small transition-colors hover:border-line-3 focus-visible:shadow-focus focus-visible:outline-none ${counts[section] === 0 ? 'text-muted-foreground' : 'text-foreground'}`}
                                >
                                    {t(`groups.section.${section}`)}
                                    <span className="text-muted-foreground">
                                        {loading ? '…' : counts[section]}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </nav>
                <p role="status" className="sr-only">
                    {searching ? t('groups.matches', { count: matches }) : ''}
                </p>
            </div>
            {loading ? (
                <div aria-busy="true" className="flex flex-col gap-3">
                    <p className="sr-only">{tCommon('pending')}</p>
                    <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
                    <span aria-hidden="true" className="m-skel h-14 w-full rounded-box" />
                    <span aria-hidden="true" className="m-skel h-28 w-full rounded-box" />
                </div>
            ) : (
                <>
                    {searching && matches === 0 && (
                        <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                            {t('groups.noMatches', { query: query.trim() })}
                        </p>
                    )}
                    {LIBRARY_SECTIONS.filter((section) => !searching || counts[section] > 0).map(
                        (section) => {
                            const Icon = SECTION_ICON[section];
                            const total =
                                section === 'landed'
                                    ? (landed?.length ?? 0)
                                    : section === 'repositories'
                                      ? (repositories?.length ?? 0)
                                      : (machines?.length ?? 0);
                            return (
                                <section
                                    key={section}
                                    aria-labelledby={headingId(section)}
                                    className="flex scroll-mt-4 flex-col gap-2.5"
                                >
                                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                        <h2
                                            id={headingId(section)}
                                            ref={(element) => {
                                                headingRefs.current[section] = element;
                                            }}
                                            tabIndex={-1}
                                            className="flex scroll-mt-4 items-center gap-2 text-body font-semibold outline-none"
                                        >
                                            <Icon
                                                aria-hidden="true"
                                                className="size-4 text-muted-foreground"
                                                strokeWidth={1.9}
                                            />
                                            {t(`groups.section.${section}`)}
                                            <span className="font-normal text-muted-foreground">
                                                {searching && section === 'landed'
                                                    ? t('groups.ofCount', {
                                                          shown: counts.landed,
                                                          count: total,
                                                      })
                                                    : section === 'landed'
                                                      ? total
                                                      : counts[section]}
                                            </span>
                                        </h2>
                                        <span className="text-small text-muted-foreground">
                                            · {texts.notes[section]}
                                        </span>
                                    </div>
                                    {sectionBody(section)}
                                </section>
                            );
                        },
                    )}
                    {hidden.length > 0 && matches > 0 && (
                        <p className="text-small text-muted-foreground">
                            {t('groups.hiddenSections', {
                                sections: hidden
                                    .map((section) => t(`groups.section.${section}`))
                                    .join(', '),
                            })}
                        </p>
                    )}
                </>
            )}
        </div>
    );
}

interface GroupBoxProps {
    readonly group: LibraryGroup;
    /** Its rows that match the search, in order. */
    readonly rows: readonly LibraryRow[];
    readonly needle: string;
    readonly folds: GroupFolds;
    readonly showAll: (count: number) => string;
}

/**
 * A repository's or a machine's group: a header (fold, name, branch or `~/.claude`, count; when
 * it was read and "Read again"), then its rows. Without items, only the header with a muted
 * line. A search unfolds it and shows every match.
 */
function GroupBox({ group, rows, needle, folds, showAll }: GroupBoxProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const listId = useId();
    const now = useNow();
    const searching = needle !== '';
    const isEmpty = group.rows.length === 0;
    const folded = !searching && folds.isFolded(group.key);
    const big = rows.length > FOLD_OVER;
    const expanded = searching || !big || folds.isExpanded(group.key);
    const visible = expanded ? rows : rows.slice(0, SHOWN_FOLDED);
    const Icon = group.location === 'repo' ? GitBranch : Laptop;
    const count = searching
        ? t('groups.ofCount', { shown: rows.length, count: group.rows.length })
        : String(group.rows.length);
    const title = (
        <>
            <Icon
                aria-hidden="true"
                className={`size-3.5 flex-none ${group.location === 'repo' ? 'text-info-text' : 'text-mod-text'}`}
                strokeWidth={1.9}
            />
            <span className="font-mono text-mono-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                {group.name}
            </span>
            <span className="text-small font-normal text-muted-foreground">· {group.detail}</span>
            <span className="rounded-full bg-muted-bg px-1.5 text-caption font-normal text-text-2">
                {count}
            </span>
        </>
    );
    return (
        <div className="overflow-hidden rounded-panel border border-line bg-background">
            <div
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 bg-muted-bg/40 px-3 py-1.5 ${isEmpty || folded ? '' : 'border-b border-line'}`}
            >
                <h3 className="flex min-w-0 flex-1 items-center">
                    {isEmpty ? (
                        <span className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2">
                            {/* The fold chevron, shown disabled: nothing to unfold, but the
                                headings stay lined up with the groups that have items. */}
                            <ChevronRight
                                aria-hidden="true"
                                className="size-4 flex-none text-muted-foreground opacity-35"
                            />
                            {title}
                            <span className="text-small font-normal text-muted-foreground">
                                {group.empty}
                            </span>
                        </span>
                    ) : (
                        <button
                            type="button"
                            aria-expanded={!folded}
                            aria-controls={listId}
                            disabled={searching}
                            onClick={() => folds.setFolded(group.key, !folded)}
                            className="flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 rounded-ctl pe-2 text-start focus-visible:shadow-focus focus-visible:outline-none"
                        >
                            {folded ? (
                                <ChevronRight
                                    aria-hidden="true"
                                    className="size-4 flex-none text-muted-foreground"
                                />
                            ) : (
                                <ChevronDown
                                    aria-hidden="true"
                                    className="size-4 flex-none text-muted-foreground"
                                />
                            )}
                            {title}
                        </button>
                    )}
                </h3>
                {group.refresh?.progress ? (
                    <span role="status" className="text-small text-muted-foreground">
                        {group.refresh.progress.kind === 'queued'
                            ? group.refresh.progress.worker === null
                                ? t('groups.queued')
                                : t('groups.queuedOn', { worker: group.refresh.progress.worker })
                            : group.refresh.progress.kind === 'asking'
                              ? t('groups.asking')
                              : t('groups.readingNow')}
                    </span>
                ) : (
                    group.readAt !== null && (
                        <span className="text-small text-muted-foreground">
                            {t('groups.read', {
                                time: relativeTime(group.readAt, now, i18n.language),
                            })}
                        </span>
                    )
                )}
                {group.refresh && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="size-8 p-0 text-muted-foreground"
                        aria-label={t('groups.readAgain', { name: group.name })}
                        loading={group.refresh.busy}
                        loadingLabel={t('groups.reading', { name: group.name })}
                        onClick={group.refresh.onRefresh}
                    >
                        <RefreshCw aria-hidden="true" className="size-3.5!" />
                    </Button>
                )}
            </div>
            {!isEmpty && (
                <div id={listId} hidden={folded}>
                    <ul aria-label={group.name} className="divide-y divide-line">
                        {visible.map((row) => (
                            <LibraryRowItem key={row.key} row={row} needle={needle} />
                        ))}
                    </ul>
                    {big && !searching && (
                        <div className="flex flex-wrap items-center gap-x-2.5 border-t border-line px-4 py-2">
                            <Button
                                type="button"
                                variant="link"
                                size="sm"
                                aria-expanded={expanded}
                                aria-controls={listId}
                                onClick={() => folds.setExpanded(group.key, !expanded)}
                            >
                                {expanded ? (
                                    <ChevronDown
                                        aria-hidden="true"
                                        className="size-3.5! rotate-180"
                                    />
                                ) : (
                                    <ChevronDown aria-hidden="true" className="size-3.5!" />
                                )}
                                {expanded ? t('groups.showFewer') : showAll(rows.length)}
                            </Button>
                            {!expanded && (
                                <span className="text-small text-muted-foreground">
                                    {t('groups.more', { count: rows.length - SHOWN_FOLDED })}
                                </span>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
