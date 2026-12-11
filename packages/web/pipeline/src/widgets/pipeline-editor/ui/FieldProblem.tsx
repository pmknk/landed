import { CircleAlert } from 'lucide-react';

/** A problem under a field that is not a design-system Field. */
export function FieldProblem({ id, message }: { readonly id?: string; readonly message: string }) {
    return (
        <p id={id} role="alert" className="flex items-start gap-1.5 text-small text-err-text">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{message}</span>
        </p>
    );
}
