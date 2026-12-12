import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
    MAX_PINNED_MEMORIES,
    memoryScopeKey,
    type Memory,
    type MemoryScope,
} from '@landed/contracts';
import {
    Badge,
    Checkbox,
    Input,
    Popover,
    PopoverContent,
    PopoverTrigger,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { Brain, Pin, Plus, Search, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useCanEditMemories } from '../model/useCanEditMemories';
import { memoryQueries } from '../api/memory.queries';

export interface MemoryPickerProps {
    readonly workspaceId: string;
    /** The picked memories' ids. */
    readonly value: readonly string[];
    readonly onChange: (memoryIds: string[]) => void;
    /** Names the chips' list and the add button for screen readers ("Memory"). */
    readonly label: string;
    /** `pin` for a ticket's pinned memories, `memory` for a block's "Always reads". */
    readonly chipIcon?: 'pin' | 'memory';
    /** The add button's text; "Add memory" by default. */
    readonly addLabel?: string;
    /**
     * Offers only the memories these scopes see (e.g. the project's and its repositories'),
     * besides the workspace's; every memory when absent.
     */
    readonly scopes?: readonly MemoryScope[];
    readonly disabled?: boolean;
    /** Only the add button: the caller lists the picked memories itself. */
    readonly hideChips?: boolean;
    /** The add button as a plain link-coloured button, as a section header's action. */
    readonly plainButton?: boolean;
}

/**
 * The picked memories as chips (each with Remove), then "Add memory": a popover with a search
 * of names and descriptions and a checkbox per memory — its name, a Draft badge and its
 * description — and, for an Owner or an Admin, "New memory…" (opens the Memory page). Outdated memories are not offered.
 */
export function MemoryPicker({
    workspaceId,
    value,
    onChange,
    label,
    chipIcon = 'pin',
    addLabel,
    scopes,
    disabled = false,
    hideChips = false,
    plainButton = false,
}: MemoryPickerProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const canEdit = useCanEditMemories();
    const searchId = useId();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const memories = useQuery(memoryQueries.list(api, workspaceId));
    const all = memories.data?.memories ?? [];
    const byId = new Map(all.map((memory) => [memory.id, memory]));
    const keys = scopes === undefined ? undefined : new Set(scopes.map(memoryScopeKey));
    const needle = query.trim().toLowerCase();
    const offered = all.filter(
        (memory) =>
            memory.status !== 'outdated' &&
            (keys === undefined ||
                memory.scope.kind === 'workspace' ||
                keys.has(memoryScopeKey(memory.scope)) ||
                value.includes(memory.id)) &&
            (needle === '' ||
                memory.name.includes(needle) ||
                memory.description.toLowerCase().includes(needle)),
    );
    const toggle = (memory: Memory, on: boolean) =>
        onChange(on ? [...value, memory.id] : value.filter((id) => id !== memory.id));
    const ChipIcon = chipIcon === 'pin' ? Pin : Brain;

    return (
        <div className="flex flex-wrap items-center gap-2">
            {!hideChips && value.length > 0 && (
                <ul aria-label={label} className="contents">
                    {value.map((id) => {
                        const name = byId.get(id)?.name ?? t('memoryPicker.unknown');
                        return (
                            <li
                                key={id}
                                className="inline-flex h-7 items-center gap-1.5 rounded-ctl bg-mod-bg ps-2 pe-1 font-mono text-mono-sm text-mod-text"
                            >
                                <ChipIcon aria-hidden="true" className="size-3" />
                                {name}
                                {!disabled && (
                                    <button
                                        type="button"
                                        aria-label={t('memoryPicker.remove', { name })}
                                        className="inline-flex size-5 items-center justify-center rounded-[4px] hover:bg-background/60 focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent"
                                        onClick={() => onChange(value.filter((one) => one !== id))}
                                    >
                                        <X aria-hidden="true" className="size-3" />
                                    </button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        disabled={disabled || value.length >= MAX_PINNED_MEMORIES}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-ctl px-2.5 text-small text-link hover:bg-info-bg focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent disabled:opacity-50 ${plainButton ? '' : 'border border-dashed border-indicator'}`}
                    >
                        <Plus aria-hidden="true" className="size-3.5" />
                        {addLabel ?? t('memoryPicker.add')}
                    </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[27rem] max-w-[calc(100vw-2rem)] p-0">
                    <div className="relative border-b border-line p-2">
                        <label htmlFor={searchId} className="sr-only">
                            {t('memoryPicker.search')}
                        </label>
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 left-4.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            id={searchId}
                            type="search"
                            value={query}
                            autoComplete="off"
                            placeholder={t('memoryPicker.search')}
                            className="border-0 ps-8 shadow-none"
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </div>
                    {offered.length > 0 ? (
                        <ul className="flex max-h-72 flex-col overflow-y-auto p-1">
                            {offered.map((memory) => (
                                <li
                                    key={memory.id}
                                    className="rounded-box px-2 py-1.5 hover:bg-muted-bg"
                                >
                                    <Checkbox
                                        checked={value.includes(memory.id)}
                                        onChange={(event) => toggle(memory, event.target.checked)}
                                        label={
                                            <span className="flex flex-wrap items-center gap-2">
                                                <span className="font-mono text-mono-sm font-semibold">
                                                    {memory.name}
                                                </span>
                                                {memory.status === 'draft' && (
                                                    <Badge variant="warn">
                                                        {t('memory.status.draft')}
                                                    </Badge>
                                                )}
                                            </span>
                                        }
                                        description={memory.description}
                                    />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="px-4 py-5 text-small text-muted-foreground">
                            {memories.data ? t('memoryPicker.none') : t('memoryPicker.loading')}
                        </p>
                    )}
                    {canEdit && (
                        <div className="border-t border-line p-1">
                            <Link
                                to="/memory"
                                className="flex items-center gap-2 rounded-box px-2 py-1.5 text-small text-text-2 no-underline hover:bg-muted-bg"
                            >
                                <Plus aria-hidden="true" className="size-3.5" />
                                {t('memoryPicker.new')}
                            </Link>
                        </div>
                    )}
                </PopoverContent>
            </Popover>
        </div>
    );
}
