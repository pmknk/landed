import { Dialog, DialogContent, DialogTitle } from '@landed/design-system';
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cx } from '../../../shared/lib/cx';

export interface PaletteCommand {
    readonly id: string;
    readonly label: string;
    readonly hint?: string;
    readonly run: () => void;
}

/** ⌘K: pause, re-plan, open a step, jump to the ticket, the sheets. */
export function Palette({
    open,
    onOpenChange,
    commands,
}: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly commands: readonly PaletteCommand[];
}) {
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const shown = useMemo(
        () => commands.filter((one) => one.label.toLowerCase().includes(query.toLowerCase())),
        [commands, query],
    );
    const run = (command: PaletteCommand | undefined) => {
        if (command === undefined) return;
        onOpenChange(false);
        setQuery('');
        command.run();
    };
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-[32rem] p-0" closeLabel="Close">
                <DialogTitle className="sr-only">Commands</DialogTitle>
                <div className="flex items-center gap-2 border-b border-line px-4">
                    <Search aria-hidden="true" className="size-4 text-faint" />
                    <input
                        autoFocus
                        aria-label="Search commands"
                        value={query}
                        onChange={(event) => {
                            setQuery(event.target.value);
                            setActive(0);
                        }}
                        onKeyDown={(event) => {
                            if (event.key === 'ArrowDown')
                                setActive((n) => Math.min(shown.length - 1, n + 1));
                            if (event.key === 'ArrowUp') setActive((n) => Math.max(0, n - 1));
                            if (event.key === 'Enter') run(shown[active]);
                        }}
                        placeholder="Pause, re-plan, open a step…"
                        className="h-12 flex-1 bg-transparent text-body-lg outline-none"
                    />
                </div>
                <ul role="listbox" aria-label="Commands" className="max-h-80 overflow-y-auto p-1.5">
                    {shown.map((command, index) => (
                        <li key={command.id} role="option" aria-selected={index === active}>
                            <button
                                type="button"
                                onMouseEnter={() => setActive(index)}
                                onClick={() => run(command)}
                                className={cx(
                                    'flex w-full items-center gap-2 rounded-[8px] px-3 py-2 text-start text-body-lg',
                                    index === active && 'bg-muted-bg',
                                )}
                            >
                                {command.label}
                                {command.hint ? (
                                    <span className="ms-auto text-small text-faint">
                                        {command.hint}
                                    </span>
                                ) : null}
                            </button>
                        </li>
                    ))}
                    {shown.length === 0 ? (
                        <li className="px-3 py-2 text-body text-muted-foreground">No command</li>
                    ) : null}
                </ul>
            </DialogContent>
        </Dialog>
    );
}
