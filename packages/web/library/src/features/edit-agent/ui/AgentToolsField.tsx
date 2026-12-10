import { blockToolNames, type Block } from '@landed/contracts';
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
import { BlockIcon } from '../../../entities/block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface AgentToolsFieldProps {
    /** The blocks the agent may call, by id, in order. */
    readonly toolIds: readonly string[];
    /** The workspace's blocks. */
    readonly blocks: readonly Block[];
    readonly onChange: (toolIds: string[]) => void;
    readonly readOnly: boolean;
}

/**
 * The agent's block tools, after the built-in "Ask a person": one row each (its kind, name and
 * "when to use it", the tool name it gets, and remove), then "Add from Blocks", a menu of the
 * workspace's blocks agents may call that it does not list yet.
 */
export function AgentToolsField({ toolIds, blocks, onChange, readOnly }: AgentToolsFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const addRef = useRef<HTMLButtonElement>(null);
    const byId = new Map(blocks.map((block) => [block.id, block]));
    const listed = toolIds.flatMap((id) => {
        const block = byId.get(id);
        return block ? [block] : [];
    });
    const names = blockToolNames(listed);
    const addable = blocks.filter((block) => block.usableAsTool && !toolIds.includes(block.id));

    return (
        <>
            {listed.map((block, index) => (
                <li
                    key={block.id}
                    className="flex flex-wrap items-center gap-3 rounded-box border border-line px-3.5 py-2.5"
                >
                    <BlockIcon look={block.kind} size="sm" />
                    <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-semibold [overflow-wrap:anywhere]">{block.name}</span>
                        <span className="text-small text-muted-foreground">
                            {block.description || t('agent.toolNoDescription')}
                        </span>
                        <code className="font-mono text-[0.6875rem] text-muted-foreground [overflow-wrap:anywhere]">
                            {names[index]}
                        </code>
                    </span>
                    {!readOnly && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t('remove', { name: block.name })}
                            className="size-8 p-0 text-muted-foreground"
                            onClick={() => {
                                onChange(toolIds.filter((id) => id !== block.id));
                                requestAnimationFrame(() => addRef.current?.focus());
                            }}
                        >
                            <X aria-hidden="true" />
                        </Button>
                    )}
                </li>
            ))}
            {!readOnly && (
                <li className="flex flex-wrap items-center gap-3">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                ref={addRef}
                                type="button"
                                variant="secondary"
                                disabled={addable.length === 0}
                            >
                                <Plus aria-hidden="true" className="size-3.5!" />
                                {t('agent.addFromBlocks')}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="min-w-72">
                            {addable.map((block) => (
                                <DropdownMenuItem
                                    key={block.id}
                                    onSelect={() => onChange([...toolIds, block.id])}
                                >
                                    <BlockIcon look={block.kind} size="sm" />
                                    {block.name}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {addable.length === 0 && (
                        <span className="text-small text-muted-foreground">
                            {blocks.some((block) => block.usableAsTool)
                                ? t('agent.noToolsToAdd')
                                : t('agent.noToolsYet')}
                        </span>
                    )}
                </li>
            )}
        </>
    );
}
