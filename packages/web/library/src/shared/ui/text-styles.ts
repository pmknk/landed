// Class lists shared by the library's controls that the design system has no component for.
import { textareaVariants } from '@landed/design-system';

/** A multi-line text control: the design system's Textarea look. */
export const TEXTAREA = textareaVariants();

/** The same, for code and Markdown: mono, a little smaller. */
export const CODE_TEXTAREA = textareaVariants({ mono: true });

/** Inline code in running text: commands, paths, tool names. */
export const INLINE_CODE =
    'rounded-[4px] bg-muted-bg px-1 py-px font-mono text-mono-sm text-code-text';

/** A native radio or checkbox in the accent colour. */
export const NATIVE_CHOICE = 'mt-0.5 size-4 shrink-0 accent-primary disabled:opacity-50';

/** The tinted square behind an agent's or a skill's icon. */
export const ICON_TILE = 'inline-flex flex-none items-center justify-center rounded-[10px]';
