/**
 * Spread on the one element of a page that fills the rest of the workspace frame on wide
 * windows (lg, 64rem and up), such as the pipeline map: there the frame is exactly the
 * window's height (less a panel docked at the bottom), the page's `main` a flex column that
 * scrolls inside itself only if the page cannot fit, and the window itself never scrolls.
 * The element takes the room left with `lg:flex-1 lg:min-h-0`; each element between it and
 * the page's root (the root included) is a flex column that does the same. A page without it
 * is as tall as its content and the window scrolls.
 */
export const FILLS_FRAME = { 'data-fills-frame': true } as const;
