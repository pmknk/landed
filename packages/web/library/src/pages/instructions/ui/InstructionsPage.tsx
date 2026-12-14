import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { CLAUDE_MD, isNestedClaudeMd, type Agent, type Instruction } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Copy, Info, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { InstructionIcon, instructionQueries } from '../../../entities/instruction';
import { LIBRARY_INDEX_ROOT, useFileItemCatalog, type FileItemRow } from '../../../entities/skill';
import { NewInstructionDialog } from '../../../features/create-instruction';
import { duplicateNameOf, useCopyFileIntoLanded } from '../../../features/transfer-item';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { relativeTime } from '../../../shared/lib/relative-time';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { ChangeBadge } from '../../../shared/ui/ChangeBadge';
import { Code } from '../../../shared/ui/Code';
import {
    EmptyInset,
    LibraryGroups,
    NoRepositories,
    RowAction,
    summaryOf,
    useLibraryPlaces,
    type LibraryRow,
    type PlacedRow,
} from '../../../widgets/library-groups';

export interface InstructionsPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/** The size of a text in UTF-8, as a person reads it: `4.2 KB`. */
function sizeOf(text: string, locale: string): string {
    const bytes = new TextEncoder().encode(text).length;
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    return bytes < 1024 ? `${format.format(bytes)} B` : `${format.format(bytes / 1024)} KB`;
}

/**
 * `/instructions`: the `h1` "Instructions", what they are and "New instruction" (for an Owner
 * or an Admin), then every instruction grouped by where it comes from — **Landed** (the
 * workspace's own, editable: the agents that attach it, when it was edited), **Repositories**
 * (per repository: its `CLAUDE.md` pinned first as project memory, then nested `CLAUDE.md`
 * files by folder and its `.claude/rules`, by name) and **Machines** (per worker:
 * `~/.claude/CLAUDE.md`). Repository and machine files open read live; Open and Copy into
 * Landed show on hover and focus. A file Landed has a copy of says "copied to Landed". Titled
 * "Instructions – Landed".
 */
export function InstructionsPage({ workspaceId }: InstructionsPageProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    useDocumentTitle(t('instructions.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const canEdit = useCanEditLibrary();
    const reasonId = useId();
    const [creating, setCreating] = useState(false);
    const instructions = useQuery(instructionQueries.list(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const files = useFileItemCatalog(workspaceId, 'instruction');
    const places = useLibraryPlaces(workspaceId);
    const copyInto = useCopyFileIntoLanded(workspaceId, 'instruction');
    const [now] = useState(() => Date.now());
    const list = instructions.data?.instructions;
    const landedNames = new Set(
        (list ?? []).map((instruction) => duplicateNameOf('instruction', instruction.name)),
    );
    const usersOf = (instruction: Instruction): Agent[] =>
        (agents.data?.agents ?? []).filter((agent) =>
            agent.instructionRefs.some(
                (ref) => ref.kind === 'landed' && ref.instructionId === instruction.id,
            ),
        );

    const landed: LibraryRow[] | undefined = list?.map((instruction) => ({
        key: `landed:${instruction.id}`,
        name: instruction.name,
        description: summaryOf(instruction.body),
        searchText: instruction.body,
        icon: <InstructionIcon />,
        typeChip: t('groups.type.instruction'),
        link: (children, attrs) => (
            <Link
                to="/instructions/$instructionId"
                params={{ instructionId: instruction.id }}
                {...attrs}
            >
                {children}
            </Link>
        ),
        source: { location: 'landed' },
        meta: t('groups.landedMeta', {
            used: t('groups.usedBy', { count: usersOf(instruction).length }),
            time: relativeTime(instruction.updatedAt, now, i18n.language),
        }),
    }));

    const fileRow = (row: FileItemRow): LibraryRow => {
        const { name } = row.item;
        const root = name === CLAUDE_MD;
        const nested = isNestedClaudeMd(name);
        const copied = landedNames.has(duplicateNameOf('instruction', name));
        const hint =
            root && row.location === 'global'
                ? '~/.claude/CLAUDE.md'
                : !root && !nested
                  ? '.claude/rules/'
                  : undefined;
        const meta = copied
            ? t('groups.copiedToLanded')
            : root && row.content
              ? sizeOf(row.content, i18n.language)
              : undefined;
        return {
            key: row.key,
            name: root || nested ? name : `${name}.md`,
            mono: true,
            description: row.skipped
                ? t('liveFile.skipped', { reason: row.skipped })
                : summaryOf(row.content),
            searchText: row.content,
            icon: <InstructionIcon />,
            pinned: root,
            ...(root || nested ? {} : { typeChip: t('groups.type.rule') }),
            ...(hint === undefined ? {} : { hint }),
            link: (children, attrs) =>
                row.location === 'repo' ? (
                    <Link
                        to="/instructions/repo/$repositoryId/$name"
                        params={{ repositoryId: row.placeId, name }}
                        {...attrs}
                    >
                        {children}
                    </Link>
                ) : (
                    <Link
                        to="/instructions/global/$workerId/$name"
                        params={{ workerId: row.placeId, name }}
                        {...attrs}
                    >
                        {children}
                    </Link>
                ),
            source: { location: row.location, name: row.placeName },
            ...(row.change ? { chips: <ChangeBadge change={row.change} /> } : {}),
            ...(meta === undefined ? {} : { meta }),
            ...(canEdit && !row.pendingOnly
                ? {
                      actions: (
                          <RowAction
                              icon={<Copy aria-hidden="true" className="size-3.5!" />}
                              label={t('groups.copyInto.action')}
                              ariaLabel={t('groups.copyInto.label', { name })}
                              disabled={!copyInto.ready}
                              onClick={() => copyInto.start(row.key)}
                          />
                      ),
                  }
                : {}),
        };
    };

    const placed: PlacedRow[] | undefined = files.rows?.map((row) => ({
        location: row.location,
        placeId: row.placeId,
        scannedAt: row.pendingOnly ? null : row.scannedAt,
        row: fileRow(row),
    }));
    const groups = places.groupsOf(placed, {
        emptyRepo: (repository) =>
            t('groups.instructions.emptyRepo', { branch: repository.mainBranch }),
        emptyMachine: () => t('groups.instructions.emptyMachine'),
        machineDetail: '~/.claude',
    });

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('instructions.heading')}</h1>
                    <p className="text-muted-foreground">{t('groups.instructions.intro')}</p>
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
            <LibraryGroups
                page="instructions"
                texts={{
                    search: t('groups.instructions.search'),
                    notes: {
                        landed: t('groups.notes.landed'),
                        repositories: t('groups.instructions.repoNote'),
                        machines: t('groups.instructions.machineNote'),
                    },
                    showAll: (count) => t('groups.instructions.showAll', { count }),
                }}
                landed={landed}
                repositories={groups.repositories}
                machines={groups.machines}
                empty={{
                    landed: (
                        <EmptyInset
                            icon={<InstructionIcon />}
                            title={t('groups.instructions.emptyLanded')}
                            text={t('groups.instructions.emptyLandedText')}
                            action={
                                canEdit && (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => setCreating(true)}
                                    >
                                        <Plus aria-hidden="true" className="size-3.5!" />
                                        {t('instructions.new')}
                                    </Button>
                                )
                            }
                        />
                    ),
                    repositories: <NoRepositories text={t('groups.instructions.noRepositories')} />,
                    machines: (
                        <EmptyInset
                            icon={<InstructionIcon />}
                            title={t('groups.noMachineItems')}
                            text={t('groups.instructions.noMachinesText')}
                            action={
                                <p className="text-small text-muted-foreground">
                                    {t('groups.fillsItself')}
                                </p>
                            }
                        />
                    ),
                }}
            />
            <p className="flex gap-2 text-small text-muted-foreground">
                <Info aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
                <span>
                    <Trans t={t} i18nKey="instructions.note" components={{ code: <Code /> }} />
                </span>
            </p>
            {copyInto.dialog}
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
