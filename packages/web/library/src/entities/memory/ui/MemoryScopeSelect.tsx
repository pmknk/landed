import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useId } from 'react';
import type { MemoryScopeOption } from '../model/useMemoryScopes';

export interface MemoryScopeSelectProps {
    readonly label: string;
    readonly options: readonly MemoryScopeOption[];
    /** The chosen option's value (`memoryScopeKey`). */
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    readonly disabled?: boolean;
}

/** "Scope": the workspace, a project or a repository, with its label above. */
export function MemoryScopeSelect({
    label,
    options,
    value,
    onValueChange,
    disabled = false,
}: MemoryScopeSelectProps) {
    const labelId = useId();
    const known = options.some((option) => option.value === value);
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <span id={labelId} className="text-label">
                {label}
            </span>
            <Select value={value} onValueChange={onValueChange} disabled={disabled}>
                <SelectTrigger aria-labelledby={labelId}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {!known && <SelectItem value={value}>{value}</SelectItem>}
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}
