import { Button } from '@landed/design-system';
import type { ReactNode } from 'react';

export interface RowActionProps {
    /** A decorative icon before the label. */
    readonly icon: ReactNode;
    readonly label: string;
    /** The label with the item's name, for screen readers ("Copy CLAUDE.md into Landed"). */
    readonly ariaLabel: string;
    readonly onClick: () => void;
    readonly disabled?: boolean;
}

/** A row's button beside Open: Copy into Landed, Test run. */
export function RowAction({ icon, label, ariaLabel, onClick, disabled = false }: RowActionProps) {
    return (
        <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label={ariaLabel}
            disabled={disabled}
            onClick={onClick}
        >
            {icon}
            {label}
        </Button>
    );
}
