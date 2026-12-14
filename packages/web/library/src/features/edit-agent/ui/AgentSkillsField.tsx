import type { SkillRef } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@landed/design-system';
import { Info, Plus, X } from 'lucide-react';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
    duplicateKey,
    SkillIcon,
    SkillLocationBadge,
    skillRefKey,
    useSkillCatalog,
} from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface AgentSkillsFieldProps {
    readonly workspaceId: string;
    /** The skills the agent lists, in order: Landed skills by id, Repo skills by folder. */
    readonly refs: readonly SkillRef[];
    readonly onChange: (refs: SkillRef[]) => void;
    readonly readOnly: boolean;
}

/**
 * The agent's skills: one row each (its book, name and "when to use it", its location badge —
 * a Repo skill says it is only there when the step uses its repository — and remove), then
 * "Add skill", a menu of the Landed and Repo skills it does not list yet. Global skills are
 * shown in the menu but cannot be picked; a tooltip says why. Where a Repo skill and a Landed
 * skill share a folder name the Landed copy wins, as in runs: the menu says a Repo skill has a
 * Landed copy, and a listed Repo skill whose Landed copy is listed too says it is left out.
 */
export function AgentSkillsField({ workspaceId, refs, onChange, readOnly }: AgentSkillsFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const addRef = useRef<HTMLButtonElement>(null);
    const globalHintId = useId();
    const catalog = useSkillCatalog(workspaceId);
    const listedKeys = new Set(refs.map(skillRefKey));
    const addableLanded = catalog.landed.filter((skill) => !listedKeys.has(skill.key));
    const addableRepo = catalog.repo.filter((skill) => !listedKeys.has(skill.key));
    const addable = addableLanded.length + addableRepo.length;
    // Folder names of the Landed skills, and of those the agent lists: a Landed copy wins.
    const landedFolders = new Set(catalog.landed.map(duplicateKey));
    const listedLandedFolders = new Set(
        catalog.landed.filter((skill) => listedKeys.has(skill.key)).map(duplicateKey),
    );

    return (
        <div className="flex flex-col gap-2.5">
            {refs.length > 0 && (
                <ul aria-label={t('agent.skills')} className="flex flex-col gap-2">
                    {refs.map((ref) => {
                        const skill = catalog.byRef(ref);
                        const key = skillRefKey(ref);
                        const name =
                            skill?.name ??
                            (ref.kind === 'repo' ? ref.folder : t('agent.skillGone'));
                        return (
                            <li
                                key={key}
                                className="flex items-center gap-3 rounded-box border border-line px-3.5 py-2.5"
                            >
                                <SkillIcon />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="font-semibold [overflow-wrap:anywhere]">
                                        {name}
                                    </span>
                                    {skill?.location === 'repo' &&
                                    listedLandedFolders.has(duplicateKey(skill)) ? (
                                        <span className="text-small text-warn-text">
                                            {t('agent.landedCopyWins')}
                                        </span>
                                    ) : skill?.location === 'repo' ? (
                                        <span className="text-small text-info-text">
                                            {t('agent.repoSkillHint', {
                                                repository: skill.repositoryKey,
                                            })}
                                        </span>
                                    ) : skill === undefined ? (
                                        <span className="text-small text-warn-text">
                                            {ref.kind === 'repo'
                                                ? t('agent.repoSkillNotIndexed', {
                                                      repository:
                                                          catalog.repoKeyOf(ref.repositoryId) ?? '',
                                                  })
                                                : t('agent.skillGoneText')}
                                        </span>
                                    ) : (
                                        skill.description && (
                                            <span className="truncate text-small text-muted-foreground">
                                                {skill.description}
                                            </span>
                                        )
                                    )}
                                </span>
                                {skill && <SkillLocationBadge skill={skill} />}
                                {!readOnly && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-label={t('remove', { name })}
                                        className="size-8 p-0 text-muted-foreground"
                                        onClick={() => {
                                            onChange(
                                                refs.filter((one) => skillRefKey(one) !== key),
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
                                disabled={addable === 0 && catalog.global.length === 0}
                            >
                                <Plus aria-hidden="true" className="size-3.5!" />
                                {t('agent.addSkill')}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="start"
                            className="max-h-96 min-w-72 overflow-auto"
                        >
                            {addableLanded.length > 0 && (
                                <DropdownMenuGroup>
                                    <DropdownMenuLabel>{t('location.landed')}</DropdownMenuLabel>
                                    {addableLanded.map((skill) => (
                                        <DropdownMenuItem
                                            key={skill.key}
                                            onSelect={() => onChange([...refs, skill.ref])}
                                        >
                                            {skill.name}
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
                                        {addableRepo.map((skill) => (
                                            <DropdownMenuItem
                                                key={skill.key}
                                                onSelect={() => onChange([...refs, skill.ref])}
                                            >
                                                <span className="flex flex-col">
                                                    <span>{skill.name}</span>
                                                    <span className="text-caption text-muted-foreground">
                                                        {t('agent.repoSkillHint', {
                                                            repository: skill.repositoryKey,
                                                        })}
                                                    </span>
                                                    {landedFolders.has(duplicateKey(skill)) && (
                                                        <span className="text-caption text-warn-text">
                                                            {t('agent.hasLandedCopy')}
                                                        </span>
                                                    )}
                                                </span>
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuGroup>
                                </>
                            )}
                            {catalog.global.length > 0 && (
                                <>
                                    {addable > 0 && <DropdownMenuSeparator />}
                                    <DropdownMenuGroup>
                                        <DropdownMenuLabel>
                                            {t('skills.filterGlobal')}
                                        </DropdownMenuLabel>
                                        {catalog.global.map((skill) => (
                                            <DropdownMenuItem
                                                key={skill.key}
                                                disabled
                                                aria-describedby={globalHintId}
                                            >
                                                <span className="flex flex-col">
                                                    <span>{skill.name}</span>
                                                    <span className="text-caption">
                                                        {t('agent.globalNotAssignable', {
                                                            worker: skill.workerName,
                                                        })}
                                                    </span>
                                                </span>
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuGroup>
                                </>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {catalog.global.length > 0 && (
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <button
                                        type="button"
                                        aria-describedby={globalHintId}
                                        className="inline-flex items-center gap-1 rounded-[4px] text-small text-muted-foreground underline decoration-dotted underline-offset-3 focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                                    >
                                        <Info aria-hidden="true" className="size-3.5" />
                                        {t('agent.whyNoGlobal')}
                                    </button>
                                </TooltipTrigger>
                                <TooltipContent className="max-w-72">
                                    {t('agent.globalTooltip')}
                                </TooltipContent>
                            </Tooltip>
                            <span id={globalHintId} className="sr-only">
                                {t('agent.globalTooltip')}
                            </span>
                        </TooltipProvider>
                    )}
                    {addable === 0 && (
                        <span className="text-small text-muted-foreground">
                            {catalog.landed.length + catalog.repo.length === 0
                                ? t('agent.noSkillsYet')
                                : t('agent.noSkillsToAdd')}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}
