import { useQuery } from '@tanstack/react-query';
import { repoPathOf, sameInstructionRef, type InstructionRef } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { Plus, X } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { InstructionIcon, instructionQueries } from '../../../entities/instruction';
import { useFileItemCatalog } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { duplicateNameOf } from '../../../shared/lib/landed-name';
import { LocationBadge } from '../../../shared/ui/LocationBadge';

export interface AgentInstructionsFieldProps {
    readonly workspaceId: string;
    /** The instructions the agent attaches, in order: Landed ones by id, Repo files by name. */
    readonly refs: readonly InstructionRef[];
    readonly onChange: (refs: InstructionRef[]) => void;
    readonly readOnly: boolean;
}

/** One choice of the "Add instruction" menu, or an attached row. */
interface Choice {
    readonly ref: InstructionRef;
    readonly name: string;
    readonly location: 'landed' | 'repo';
    readonly placeName: string;
}

const refKey = (ref: InstructionRef): string =>
    ref.kind === 'landed' ? `landed:${ref.instructionId}` : `repo:${ref.repositoryId}:${ref.name}`;

/**
 * The agent's instructions: one row each (its scroll, name, where it comes from — a Repo file
 * says it is read from the ticket's branch only when the step uses its repository — and
 * remove), then "Add instruction", a menu of the Landed instructions and the repositories'
 * `CLAUDE.md` and rules it does not attach yet. A machine's `~/.claude/CLAUDE.md` is never
 * offered: runs don't depend on one worker's files.
 */
export function AgentInstructionsField({
    workspaceId,
    refs,
    onChange,
    readOnly,
}: AgentInstructionsFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const addRef = useRef<HTMLButtonElement>(null);
    const landed = useQuery(instructionQueries.list(api, workspaceId));
    const files = useFileItemCatalog(workspaceId, 'instruction');
    const landedChoices: Choice[] = (landed.data?.instructions ?? []).map((instruction) => ({
        ref: { kind: 'landed', instructionId: instruction.id },
        name: instruction.name,
        location: 'landed',
        placeName: '',
    }));
    const repoChoices: Choice[] = (files.rows ?? []).flatMap((row): Choice[] =>
        row.location === 'repo' && row.item.kind === 'instruction'
            ? [
                  {
                      ref: { kind: 'repo', repositoryId: row.placeId, name: row.item.name },
                      name: row.item.name,
                      location: 'repo',
                      placeName: row.placeName,
                  },
              ]
            : [],
    );
    const choiceOf = (ref: InstructionRef): Choice | undefined =>
        [...landedChoices, ...repoChoices].find((one) => sameInstructionRef(one.ref, ref));
    const attached = (ref: InstructionRef): boolean =>
        refs.some((one) => sameInstructionRef(one, ref));
    const addableLanded = landedChoices.filter((one) => !attached(one.ref));
    const addableRepo = repoChoices.filter((one) => !attached(one.ref));
    const addable = addableLanded.length + addableRepo.length;
    // The names Landed keeps its instructions by: a repository file with a Landed copy says so.
    const landedNames = new Set(
        landedChoices.map((choice) => duplicateNameOf('instruction', choice.name)),
    );

    return (
        <div className="flex flex-col gap-2.5">
            {refs.length > 0 && (
                <ul aria-label={t('agent.instructionRefs')} className="flex flex-col gap-2">
                    {refs.map((ref) => {
                        const choice = choiceOf(ref);
                        const name =
                            choice?.name ??
                            (ref.kind === 'repo' ? ref.name : t('agent.instructionGone'));
                        return (
                            <li
                                key={refKey(ref)}
                                className="flex items-center gap-3 rounded-box border border-line px-3.5 py-2.5"
                            >
                                <InstructionIcon />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="font-semibold [overflow-wrap:anywhere]">
                                        {name}
                                    </span>
                                    {ref.kind === 'repo' ? (
                                        <span
                                            className={
                                                choice
                                                    ? 'text-small text-info-text'
                                                    : 'text-small text-warn-text'
                                            }
                                        >
                                            {choice
                                                ? t('agent.repoInstructionHint', {
                                                      path: repoPathOf({
                                                          kind: 'instruction',
                                                          name: ref.name,
                                                      }),
                                                      repository: choice.placeName,
                                                  })
                                                : t('agent.repoInstructionNotIndexed')}
                                        </span>
                                    ) : choice ? (
                                        <span className="text-small text-muted-foreground">
                                            {t('agent.landedInstructionHint')}
                                        </span>
                                    ) : (
                                        <span className="text-small text-warn-text">
                                            {t('agent.instructionGoneText')}
                                        </span>
                                    )}
                                </span>
                                {choice && (
                                    <LocationBadge
                                        location={choice.location}
                                        placeName={choice.placeName}
                                    />
                                )}
                                {!readOnly && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-label={t('remove', { name })}
                                        className="size-8 p-0 text-muted-foreground"
                                        onClick={() => {
                                            onChange(
                                                refs.filter((one) => !sameInstructionRef(one, ref)),
                                            );
                                            requestAnimationFrame(() => addRef.current?.focus());
                                        }}
                                    >
                                        <X aria-hidden="true" />
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {!readOnly && (
                <div className="flex flex-wrap items-center gap-3">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                ref={addRef}
                                type="button"
                                variant="secondary"
                                disabled={addable === 0}
                            >
                                <Plus aria-hidden="true" className="size-3.5!" />
                                {t('agent.addInstruction')}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="start"
                            className="max-h-96 min-w-72 overflow-auto"
                        >
                            {addableLanded.length > 0 && (
                                <DropdownMenuGroup>
                                    <DropdownMenuLabel>{t('location.landed')}</DropdownMenuLabel>
                                    {addableLanded.map((choice) => (
                                        <DropdownMenuItem
                                            key={refKey(choice.ref)}
                                            onSelect={() => onChange([...refs, choice.ref])}
                                        >
                                            {choice.name}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuGroup>
                            )}
                            {addableRepo.length > 0 && (
                                <>
                                    {addableLanded.length > 0 && <DropdownMenuSeparator />}
                                    <DropdownMenuGroup>
                                        <DropdownMenuLabel>
                                            {t('skills.filterRepo')}
                                        </DropdownMenuLabel>
                                        {addableRepo.map((choice) => (
                                            <DropdownMenuItem
                                                key={refKey(choice.ref)}
                                                onSelect={() => onChange([...refs, choice.ref])}
                                            >
                                                <span className="flex flex-col">
                                                    <span>{choice.name}</span>
                                                    <span className="text-caption text-muted-foreground">
                                                        {choice.placeName}
                                                    </span>
                                                    {landedNames.has(
                                                        duplicateNameOf('instruction', choice.name),
                                                    ) && (
                                                        <span className="text-caption text-warn-text">
                                                            {t('agent.hasLandedInstructionCopy')}
                                                        </span>
                                                    )}
                                                </span>
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuGroup>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {addable === 0 && (
                        <span className="text-small text-muted-foreground">
                            {landedChoices.length + repoChoices.length === 0
                                ? t('agent.noInstructionsYet')
                                : t('agent.noInstructionsToAdd')}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}
