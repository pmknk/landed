import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { CLAUDE_MD, repoPathOf, type Agent, type Instruction } from '@landed/contracts';
import { Badge, Button, Markdown, SegmentedControl, splitFrontmatter } from '@landed/design-system';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Files, Info, Plus } from 'lucide-react';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { InstructionIcon, instructionQueries } from '../../../entities/instruction';
import { LIBRARY_INDEX_ROOT, useFileItemCatalog, type FileItemRow } from '../../../entities/skill';
import { NewInstructionDialog } from '../../../features/create-instruction';
import { duplicateNameOf } from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import { Code } from '../../../shared/ui/Code';
import { LocationBadge } from '../../../shared/ui/LocationBadge';

/** A `--d` stagger step for the motion classes. */
const stagger = (d: number) => ({ '--d': d }) as CSSProperties;

/** Which instructions the list shows. */
const Filter = {
    All: 'all',
    Landed: 'landed',
    Repo: 'repo',
    Global: 'global',
    Duplicates: 'duplicates',
} as const;
type Filter = (typeof Filter)[keyof typeof Filter];
const isFilter = (value: string): value is Filter =>
    (Object.values(Filter) as string[]).includes(value);

/** An instruction anywhere: a Landed one, or a file of a repository or a machine. */
type InstructionEntry =
    | {
          readonly location: 'landed';
          readonly key: string;
          readonly name: string;
          readonly instruction: Instruction;
      }
    | {
          readonly location: 'repo' | 'global';
          readonly key: string;
          readonly name: string;
          readonly row: FileItemRow;
      };

/** Copies that are the same instruction: the same name as Landed keeps it, case aside. */
const duplicateKey = (entry: InstructionEntry): string =>
    duplicateNameOf('instruction', entry.name);

const CARD =
    'relative flex w-full flex-col gap-3 rounded-panel border border-line bg-background p-4 shadow-[0_1px_2px_var(--line)] transition-[border-color,box-shadow] duration-150 hover:border-line-3 has-focus-visible:shadow-focus';
const COVER_LINK =
    "text-foreground no-underline outline-none after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline";

export interface InstructionsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/instructions`: the `h1` "Instructions", what an instruction is and "New instruction" (for an
 * Owner or an Admin), filters All / Landed / Repositories / Global / Duplicates, then a card per
 * instruction: a Landed instruction (its name, version and the agents that attach it), a
 * repository's `CLAUDE.md` or `.claude/rules/*.md`, or a machine's `~/.claude/CLAUDE.md` — its
 * location, a change waiting in a pull request and the start of its text as Markdown. A name in
 * two or more places shows "Duplicates" with "Merge…". Titled "Instructions – Landed".
 */
export function InstructionsPage({ workspaceId }: InstructionsPageProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('instructions.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const headingId = useId();
    const [creating, setCreating] = useState(false);
    const instructions = useQuery(instructionQueries.list(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const files = useFileItemCatalog(workspaceId, 'instruction');
    const [filter, setFilter] = useState<Filter>(Filter.All);
    const list = instructions.data?.instructions;
    const all: InstructionEntry[] | undefined =
        list === undefined
            ? undefined
            : [
                  ...list.map(
                      (instruction): InstructionEntry => ({
                          location: 'landed',
                          key: `landed:${instruction.id}`,
                          name: instruction.name,
                          instruction,
                      }),
                  ),
                  ...(files.rows ?? []).map(
                      (row): InstructionEntry => ({
                          location: row.location,
                          key: row.key,
                          name: row.item.name,
                          row,
                      }),
                  ),
              ];
    const copiesOf = new Map<string, number>();
    for (const entry of all ?? []) {
        copiesOf.set(duplicateKey(entry), (copiesOf.get(duplicateKey(entry)) ?? 0) + 1);
    }
    const duplicatesOf = (entry: InstructionEntry): number => {
        const count = copiesOf.get(duplicateKey(entry)) ?? 0;
        return count > 1 ? count : 0;
    };
    const shown = (all ?? [])
        .filter((entry) =>
            filter === Filter.All
                ? true
                : filter === Filter.Duplicates
                  ? duplicatesOf(entry) > 0
                  : entry.location === filter,
        )
        .sort((a, b) =>
            filter === Filter.Duplicates ? duplicateKey(a).localeCompare(duplicateKey(b)) : 0,
        );
    const count = (location: InstructionEntry['location']): number | undefined =>
        all === undefined ? undefined : all.filter((entry) => entry.location === location).length;
    const usersOf = (instruction: Instruction): Agent[] =>
        (agents.data?.agents ?? []).filter((agent) =>
            agent.instructionRefs.some(
                (ref) => ref.kind === 'landed' && ref.instructionId === instruction.id,
            ),
        );

    let content;
    if (all) {
        content =
            shown.length > 0 ? (
                <ul
                    aria-labelledby={headingId}
                    className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-4"
                >
                    {shown.map((entry, index) => (
                        <li key={entry.key} className="m-rise flex" style={stagger(index)}>
                            {entry.location === 'landed' ? (
                                <LandedInstructionCard
                                    instruction={entry.instruction}
                                    usedBy={usersOf(entry.instruction)}
                                    duplicates={duplicatesOf(entry)}
                                    mergeName={canEdit ? duplicateKey(entry) : null}
                                />
                            ) : (
                                <InstructionFileCard
                                    row={entry.row}
                                    duplicates={duplicatesOf(entry)}
                                    mergeName={canEdit ? duplicateKey(entry) : null}
                                />
                            )}
                        </li>
                    ))}
                </ul>
            ) : all.length > 0 ? (
                <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                    {t('instructions.noneHere')}
                </p>
            ) : (
                <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                    <InstructionIcon size="lg" />
                    <p className="text-h2">{t('instructions.empty.heading')}</p>
                    <p className="max-w-110 text-muted-foreground">
                        {t('instructions.empty.text')}
                    </p>
                    {canEdit && (
                        <Button type="button" size="lg" onClick={() => setCreating(true)}>
                            {t('instructions.new')}
                        </Button>
                    )}
                </div>
            );
    } else if (instructions.isError) {
        content = <LoadFailed onRetry={() => void instructions.refetch()} />;
    } else {
        content = (
            <div
                aria-busy="true"
                className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-4"
            >
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-56 rounded-box" />
                <span aria-hidden="true" className="m-skel h-56 rounded-box" />
                <span aria-hidden="true" className="m-skel h-56 rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('instructions.heading')}</h1>
                    <p className="text-muted-foreground">{t('instructions.intro')}</p>
                </div>
                <div className="flex items-center gap-3">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('readOnly')}
                        </p>
                    )}
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(true)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('instructions.new')}
                    </Button>
                </div>
            </div>
            <section aria-labelledby={headingId} className="flex flex-col gap-3">
                <h2 id={headingId} className="text-body font-semibold">
                    {t('instructions.inWorkspace')}{' '}
                    {all && all.length > 0 && (
                        <span className="font-normal text-muted-foreground">{shown.length}</span>
                    )}
                </h2>
                <div className="flex flex-wrap items-center gap-3">
                    <SegmentedControl
                        legend={t('instructions.location')}
                        legendHidden
                        value={filter}
                        onValueChange={(value) => setFilter(isFilter(value) ? value : Filter.All)}
                        options={[
                            { value: Filter.All, label: t('skills.filterAll'), count: all?.length },
                            {
                                value: Filter.Landed,
                                label: t('skills.filterLanded'),
                                count: count('landed'),
                            },
                            {
                                value: Filter.Repo,
                                label: t('skills.filterRepo'),
                                count: count('repo'),
                            },
                            {
                                value: Filter.Global,
                                label: t('skills.filterGlobal'),
                                count: count('global'),
                            },
                            {
                                value: Filter.Duplicates,
                                label: t('skills.filterDuplicates'),
                                count:
                                    all === undefined
                                        ? undefined
                                        : all.filter((entry) => duplicatesOf(entry) > 0).length,
                            },
                        ]}
                    />
                </div>
                {content}
            </section>
            <p className="flex gap-2 text-small text-muted-foreground">
                <Info aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                <span>
                    <Trans t={t} i18nKey="instructions.note" components={{ code: <Code /> }} />
                </span>
            </p>
            {canEdit && (
                <NewInstructionDialog
                    workspaceId={workspaceId}
                    open={creating}
                    onOpenChange={setCreating}
                    onCreated={(instruction) =>
                        void navigate({
                            to: '/instructions/$instructionId',
                            params: { instructionId: instruction.id },
                        })
                    }
                    onCreatedInRepo={({ repositoryId, name }) => {
                        void queryClient.invalidateQueries({ queryKey: LIBRARY_INDEX_ROOT });
                        void navigate({
                            to: '/instructions/repo/$repositoryId/$name',
                            params: { repositoryId, name },
                        });
                    }}
                />
            )}
        </div>
    );
}

interface PlaceLineProps {
    readonly location: 'landed' | 'repo' | 'global';
    readonly placeName: string;
    readonly duplicates: number;
    readonly mergeName: string | null;
    /** What the card is called, for "Merge…"'s label. */
    readonly name: string;
    readonly children?: ReactNode;
}

/** Where an instruction lives, a waiting change, and its duplicates with "Merge…". */
function PlaceLine({ location, placeName, duplicates, mergeName, name, children }: PlaceLineProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <LocationBadge location={location} placeName={placeName} />
            {children}
            {duplicates > 0 && (
                <Badge icon={<Files />}>{t('skills.duplicates', { count: duplicates })}</Badge>
            )}
            {duplicates > 0 && mergeName !== null && (
                <Link
                    to="/instructions/merge/$name"
                    params={{ name: mergeName }}
                    className="relative z-10 text-small text-link underline underline-offset-3"
                    aria-label={t('instructions.mergeLabel', { name })}
                >
                    {t('skills.merge')}
                </Link>
            )}
        </div>
    );
}

/**
 * The start of an instruction's text, rendered as Markdown and faded out at the bottom. It is
 * a glimpse only — the card's link opens the whole text — so it is inert: its links can't be
 * reached, and it isn't read out twice.
 */
function Preview({ text }: { readonly text: string }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (text.trim() === '') {
        return <p className="text-small text-muted-foreground">{t('liveFile.noText')}</p>;
    }
    // A rule's frontmatter (`paths:`) says where it applies; the body is what it says.
    const front = splitFrontmatter(text);
    const paths = front?.fields.find(([key]) => key === 'paths')?.[1];
    return (
        <>
            {paths && (
                <p className="text-small text-text-2 [overflow-wrap:anywhere]">
                    <Trans
                        t={t}
                        i18nKey="instructions.paths"
                        values={{
                            paths: paths
                                .split('\n')
                                .map((one) => one.replace(/^-\s*/, ''))
                                .filter((one) => one !== '')
                                .join(', '),
                        }}
                        components={{ code: <Code /> }}
                    />
                </p>
            )}
            <Glimpse text={front?.body ?? text} />
        </>
    );
}

/** The faded, inert Markdown of a preview. */
function Glimpse({ text }: { readonly text: string }) {
    return (
        <div
            inert
            className="relative max-h-36 overflow-hidden rounded-ctl bg-muted-bg/60 px-3 py-2 [mask-image:linear-gradient(to_bottom,black_65%,transparent)]"
        >
            <Markdown compact>{text.slice(0, 2000)}</Markdown>
        </div>
    );
}

interface LandedInstructionCardProps {
    readonly instruction: Instruction;
    readonly usedBy: readonly Agent[];
    readonly duplicates: number;
    readonly mergeName: string | null;
}

/** A Landed instruction: its name (the link to its editor), version, text and its agents. */
function LandedInstructionCard({
    instruction,
    usedBy,
    duplicates,
    mergeName,
}: LandedInstructionCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <article className={CARD}>
            <div className="flex items-start gap-3">
                <InstructionIcon />
                <div className="flex min-w-0 flex-1 flex-col">
                    <h3 className="text-[0.9375rem] leading-5 font-semibold [overflow-wrap:anywhere]">
                        <Link
                            to="/instructions/$instructionId"
                            params={{ instructionId: instruction.id }}
                            className={COVER_LINK}
                        >
                            {instruction.name}
                        </Link>
                    </h3>
                    <span className="text-small text-muted-foreground">
                        {t('instruction.version', { version: instruction.version })}
                    </span>
                </div>
            </div>
            <PlaceLine
                location="landed"
                placeName=""
                duplicates={duplicates}
                mergeName={mergeName}
                name={instruction.name}
            />
            <Preview text={instruction.body} />
            <p className="mt-auto border-t border-line pt-3 text-small text-muted-foreground [overflow-wrap:anywhere]">
                {usedBy.length > 0
                    ? t('instructions.usedBy', {
                          count: usedBy.length,
                          names: usedBy.map((agent) => agent.name).join(', '),
                      })
                    : t('instructions.unused')}
            </p>
        </article>
    );
}

interface InstructionFileCardProps {
    readonly row: FileItemRow;
    readonly duplicates: number;
    readonly mergeName: string | null;
}

/** A repository's `CLAUDE.md` or rule, or a machine's `CLAUDE.md`: read live from its link. */
function InstructionFileCard({ row, duplicates, mergeName }: InstructionFileCardProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const path = row.location === 'repo' ? repoPathOf(row.item) : '~/.claude/CLAUDE.md';
    return (
        <article className={CARD}>
            <div className="flex items-start gap-3">
                <InstructionIcon />
                <div className="flex min-w-0 flex-1 flex-col">
                    <h3 className="text-[0.9375rem] leading-5 font-semibold [overflow-wrap:anywhere]">
                        {row.location === 'repo' ? (
                            <Link
                                to="/instructions/repo/$repositoryId/$name"
                                params={{ repositoryId: row.placeId, name: row.item.name }}
                                className={COVER_LINK}
                            >
                                {row.item.name}
                            </Link>
                        ) : (
                            <Link
                                to="/instructions/global/$workerId/$name"
                                params={{ workerId: row.placeId, name: row.item.name }}
                                className={COVER_LINK}
                            >
                                {row.item.name}
                            </Link>
                        )}
                    </h3>
                    {row.location === 'repo' && row.item.name === CLAUDE_MD ? (
                        <span className="text-small text-muted-foreground">
                            {t('instructions.rootFile')}
                        </span>
                    ) : (
                        <span className="font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                            {path}
                        </span>
                    )}
                </div>
            </div>
            <PlaceLine
                location={row.location}
                placeName={row.placeName}
                duplicates={duplicates}
                mergeName={mergeName}
                name={row.item.name}
            >
                {row.change && <ChangeBadge change={row.change} />}
            </PlaceLine>
            {row.skipped ? (
                <p className="text-small text-warn-text">
                    {t('liveFile.skipped', { reason: row.skipped })}
                </p>
            ) : (
                <Preview text={row.content} />
            )}
            <p className="mt-auto border-t border-line pt-3 text-small text-muted-foreground">
                {t(
                    row.location === 'repo'
                        ? 'instructions.repoFileNote'
                        : 'instructions.globalFileNote',
                    { repository: row.placeName },
                )}
            </p>
        </article>
    );
}
