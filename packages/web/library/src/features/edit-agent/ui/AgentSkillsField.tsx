import type { Skill } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { Plus, X } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { SkillIcon } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface AgentSkillsFieldProps {
    /** The skills the agent lists, by id, in order. */
    readonly skillIds: readonly string[];
    /** The workspace's skills. */
    readonly skills: readonly Skill[];
    readonly onChange: (skillIds: string[]) => void;
    readonly readOnly: boolean;
}

/**
 * The agent's skills: one row each (its book, name and "when to use it", "Workspace", and
 * remove), then "Add skill", a menu of the workspace's skills it does not list yet.
 */
export function AgentSkillsField({ skillIds, skills, onChange, readOnly }: AgentSkillsFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const addRef = useRef<HTMLButtonElement>(null);
    const byId = new Map(skills.map((skill) => [skill.id, skill]));
    const listed = skillIds.flatMap((id) => {
        const skill = byId.get(id);
        return skill ? [skill] : [];
    });
    const addable = skills.filter((skill) => !skillIds.includes(skill.id));

    return (
        <div className="flex flex-col gap-2.5">
            {listed.length > 0 && (
                <ul aria-label={t('agent.skills')} className="flex flex-col gap-2">
                    {listed.map((skill) => (
                        <li
                            key={skill.id}
                            className="flex items-center gap-3 rounded-box border border-line px-3.5 py-2.5"
                        >
                            <SkillIcon />
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span className="font-semibold [overflow-wrap:anywhere]">
                                    {skill.name}
                                </span>
                                {skill.description && (
                                    <span className="truncate text-small text-muted-foreground">
                                        {skill.description}
                                    </span>
                                )}
                            </span>
                            <span className="text-small text-muted-foreground">
                                {t('agent.skillSource')}
                            </span>
                            {!readOnly && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={t('remove', { name: skill.name })}
                                    className="size-8 p-0 text-muted-foreground"
                                    onClick={() => {
                                        onChange(skillIds.filter((id) => id !== skill.id));
                                        requestAnimationFrame(() => addRef.current?.focus());
                                    }}
                                >
                                    <X aria-hidden="true" />
                                </Button>
                            )}
                        </li>
                    ))}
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
                                disabled={addable.length === 0}
                            >
                                <Plus aria-hidden="true" className="size-3.5!" />
                                {t('agent.addSkill')}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="min-w-64">
                            {addable.map((skill) => (
                                <DropdownMenuItem
                                    key={skill.id}
                                    onSelect={() => onChange([...skillIds, skill.id])}
                                >
                                    {skill.name}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {addable.length === 0 && (
                        <span className="text-small text-muted-foreground">
                            {skills.length === 0
                                ? t('agent.noSkillsYet')
                                : t('agent.noSkillsToAdd')}
                        </span>
                    )}
                </div>
            )}
        </div>
    );
}
