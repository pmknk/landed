/**
 * Spread on the one element of a page that fills the rest of the workspace frame wherever the
 * navigation sits beside the page (51.25rem, 820 CSS px, and up), such as a chat: there the
 * frame is exactly the window's height (less a panel docked at the bottom), the page's `main` a
 * flex column that scrolls inside itself only if the page cannot fit, and the window itself
 * never scrolls. The element takes the room left with `min-[51.25rem]:flex-1
 * min-[51.25rem]:min-h-0`; each element between it and the page's root (the root included) is
 * a flex column that does the same. Every scrolling box inside it is `relative`, so that what
 * it positions (e.g. an `sr-only` heading far down a list) scrolls with it instead of making
 * `main` taller. A page without it is as tall as its content and the window scrolls.
 */
export const FILLS_FRAME = { 'data-fills-frame': 'beside-nav' } as const;

/**
 * `FILLS_FRAME` only on wide windows (lg, 64rem and up), for an element whose narrower layout
 * is stacked and as tall as its content, such as the pipeline map with its inspector below:
 * below lg the window scrolls. Its elements use `lg:flex-1 lg:min-h-0`.
 */
export const FILLS_FRAME_FROM_LG = { 'data-fills-frame': 'lg' } as const;
