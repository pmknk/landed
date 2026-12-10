import { Button } from '@landed/design-system';
import { Plus } from 'lucide-react';

/** "+ Add …" below a list of an editor: a link-coloured ghost button. */
export function AddButton({
    label,
    onClick,
    disabled,
}: {
    readonly label: string;
    readonly onClick: () => void;
    readonly disabled?: boolean;
}) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="self-start px-1.5 text-link hover:text-link-hover"
            onClick={onClick}
        >
            <Plus aria-hidden="true" className="size-3.5!" />
            {label}
        </Button>
    );
}
