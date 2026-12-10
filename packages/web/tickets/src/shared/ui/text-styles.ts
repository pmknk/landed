/** A multi-line text field, drawn like the design system's Input. */
export const TEXTAREA =
    'w-full min-w-0 rounded-ctl border border-control bg-background px-3 py-2 text-body-lg text-foreground placeholder:text-muted-foreground transition-[border-color] duration-150 focus-visible:border-indicator focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent aria-invalid:border-err read-only:bg-surface sm:text-body';

/** A log or a block of data, in mono on the code background. */
export const LOG_BLOCK =
    'max-h-72 overflow-auto rounded-[8px] bg-code-bg px-3.5 py-3 font-mono text-[0.8125rem] leading-5 whitespace-pre-wrap text-code-text [overflow-wrap:anywhere]';

/** A choice drawn as a card around its radio, raised while it is checked. */
export const CHOICE_CARD =
    'flex cursor-pointer gap-3 rounded-box border border-line px-3.5 py-3 has-checked:border-indicator has-checked:shadow-[inset_0_0_0_1px_var(--indicator)] has-focus-visible:shadow-focus-control forced-colors:has-checked:border-[Highlight]';
