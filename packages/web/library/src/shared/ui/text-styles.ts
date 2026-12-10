// Class lists shared by the library's controls that the design system has no component for.

/** A multi-line text control, with the design system's input edge, focus and error states. */
export const TEXTAREA =
    'w-full min-w-0 rounded-ctl border border-control bg-background px-3 py-2 text-body-lg text-foreground placeholder:text-muted-foreground transition-[border-color] duration-150 focus-visible:border-indicator focus-visible:shadow-focus-control focus-visible:outline-2 focus-visible:outline-transparent aria-invalid:border-err read-only:bg-surface sm:text-body';

/** The same, for code and Markdown: mono, a little smaller. */
export const CODE_TEXTAREA = `${TEXTAREA} font-mono text-[0.8125rem]! leading-5`;

/** Inline code in running text: commands, paths, tool names. */
export const INLINE_CODE =
    'rounded-[4px] bg-muted-bg px-1 py-px font-mono text-mono-sm text-code-text';

/** A native radio or checkbox in the accent colour. */
export const NATIVE_CHOICE = 'mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-50';

/** The tinted square behind an agent's or a skill's icon. */
export const ICON_TILE = 'inline-flex flex-none items-center justify-center rounded-[10px]';
