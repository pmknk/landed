/**
 * The empty card a workspace page shows until it has content (spec app-shell, criterion 6):
 * decorative, hidden from assistive technology, with no text.
 */
export function EmptyCard() {
    return (
        <div aria-hidden="true" className="min-h-60 rounded-box border border-line bg-surface" />
    );
}
