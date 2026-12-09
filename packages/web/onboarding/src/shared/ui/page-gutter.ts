/**
 * The onboarding pages' frame, as drawn: a side gutter of 20 px on a narrow screen up to 48 px,
 * so 320 px still fits (TRD R10), on the page colour with a faint dot grid.
 */
export const PAGE_GUTTER = 'px-[clamp(1.25rem,5vw,3rem)]';

/** The whole page: header, `main` and footer in a column over the dot grid. */
export const ONBOARDING_PAGE = `flex min-h-dvh flex-col gap-8 bg-background bg-[radial-gradient(var(--line)_1px,transparent_1px)] bg-size-[22px_22px] py-6 ${PAGE_GUTTER}`;

/** The card in the middle of `main` that holds a step, fading in as the page opens. */
const CARD =
    'm-page flex w-full flex-col rounded-panel border border-line bg-background p-5 shadow-lift min-[30rem]:p-8';

/** A step's card: at most 560 px. */
export const ONBOARDING_CARD = `${CARD} max-w-140`;

/** A step's card with code to copy (connect a worker): at most 640 px, so a command fits. */
export const ONBOARDING_WIDE_CARD = `${CARD} max-w-160`;

/** The onboarding pages' `h1`: 24/30, semibold, tightly tracked, as drawn. */
export const PAGE_HEADING =
    'text-[1.5rem] leading-[1.875rem] font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]';

/** A workspace page: header, `main` and footer in a column on the page colour. */
export const WORKSPACE_PAGE = `flex min-h-dvh flex-col gap-8 bg-background py-6 ${PAGE_GUTTER}`;
