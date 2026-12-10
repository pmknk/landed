import { Button } from '@landed/design-system';
import { X } from 'lucide-react';

/** A row's ✕: removes the row; its name says which. */
export function RemoveButton({
    label,
    onClick,
}: {
    readonly label: string;
    readonly onClick: () => void;
}) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={label}
            className="size-8 flex-none p-0 text-muted-foreground"
            onClick={onClick}
        >
            <X aria-hidden="true" />
        </Button>
    );
}
