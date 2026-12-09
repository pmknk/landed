import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import { RadioGroup } from 'radix-ui';
import { cn } from '../../lib/cn';
import { ThemePreference, useTheme } from '../../theme/ThemeProvider';

export interface ThemeToggleLabels {
    readonly group: string;
    readonly dark: string;
    readonly light: string;
    readonly system: string;
}

export interface ThemeToggleProps {
    /** Accessible names of the group and the options (ADR 0007); English by default. */
    readonly labels?: Partial<ThemeToggleLabels>;
    /** Controlled preference; without it the toggle shows and sets `useTheme()`'s preference. */
    readonly value?: ThemePreference;
    readonly onValueChange?: (preference: ThemePreference) => void;
    readonly className?: string;
}

const DEFAULT_LABELS: ThemeToggleLabels = {
    group: 'Theme',
    dark: 'Dark',
    light: 'Light',
    system: 'System',
};

const OPTIONS: ReadonlyArray<readonly [ThemePreference, LucideIcon]> = [
    [ThemePreference.Dark, Moon],
    [ThemePreference.Light, Sun],
    [ThemePreference.System, Monitor],
];

/**
 * Dark, light or system theme as a radio group: arrow keys move and select, the checked
 * option is the group's one Tab stop. The checked option is filled in `primary` with an
 * `indicator` edge (ink in the light theme, where yellow on white is too faint) and, in
 * forced colours, `Highlight`.
 */
export function ThemeToggle({ labels, value, onValueChange, className }: ThemeToggleProps) {
    const names = { ...DEFAULT_LABELS, ...labels };
    const theme = useTheme();

    const choose = (preference: ThemePreference) => {
        onValueChange?.(preference);
        if (value === undefined) theme.setPreference(preference);
    };

    return (
        <RadioGroup.Root
            aria-label={names.group}
            value={value ?? theme.preference}
            onValueChange={(preference) => choose(preference as ThemePreference)}
            className={cn(
                'inline-flex gap-1 rounded-ctl border border-line bg-surface p-1',
                className,
            )}
        >
            {OPTIONS.map(([preference, Icon]) => (
                <RadioGroup.Item
                    key={preference}
                    value={preference}
                    aria-label={names[preference]}
                    title={names[preference]}
                    // Radix ignores Enter on a radio (WAI-ARIA); the design selects with it too.
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') choose(preference);
                    }}
                    className={cn(
                        'inline-flex size-8 items-center justify-center rounded-ctl border-2 border-transparent text-muted-foreground',
                        'aria-checked:border-indicator aria-checked:bg-primary aria-checked:text-primary-foreground',
                        'forced-colors:aria-checked:bg-[color:Highlight] forced-colors:aria-checked:text-[color:HighlightText]',
                    )}
                >
                    <Icon aria-hidden="true" className="size-4" />
                </RadioGroup.Item>
            ))}
        </RadioGroup.Root>
    );
}
