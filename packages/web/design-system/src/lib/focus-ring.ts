/**
 * The action focus ring (`--focus-ring`) on keyboard focus only, with the transparent
 * outline that forced-colours mode draws in its place. Controls use `shadow-focus-control`
 * instead; a banner focused from script uses `:focus`.
 */
export const actionFocusRing =
    'focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent';

/**
 * The control focus ring of a text control: the `indicator` edge plus `focus-ring-control`,
 * on the element that has the rounded edge, so the ring follows its corners (Input, Textarea).
 */
export const controlFocusRing =
    'focus-visible:border-indicator focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent';

/**
 * A composite field: a rounded box around a borderless text entry and some parts of its own
 * (a chat composer and its Send button, a chip list, the code editor). The box draws the
 * control ring while anything in it has focus; the entry draws none, since its own box is
 * square. Put `focusRingField` and these classes on the box and `focusRingInside` on the
 * entry: the base layer then leaves the entry's ring out, and forced-colours mode draws its
 * outline around the box, following the box's corners.
 */
export const fieldFocusRing = 'focus-within:border-indicator focus-within:shadow-focus-control';

/** The box of a composite field (see `fieldFocusRing`). */
export const focusRingField = { 'data-focus-ring': 'field' } as const;

/** The text entry inside a composite field, which draws no ring of its own. */
export const focusRingInside = { 'data-focus-ring': 'inside' } as const;
