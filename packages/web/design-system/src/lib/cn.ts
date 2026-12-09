import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * The Landed type steps of `styles/theme.css` (`text-label`, `text-small`, …). tailwind-merge
 * only knows Tailwind's own sizes and would read these as text colours, dropping one of
 * `text-label text-foreground`.
 */
const TYPE_STEPS = [
    'display',
    'h1',
    'h2',
    'h3',
    'h4',
    'body-lg',
    'body',
    'small',
    'label',
    'caption',
    'mono',
    'mono-sm',
];

/**
 * The Landed radius (`rounded-ctl`, `rounded-box`, `rounded-panel`) and shadow (`shadow-focus`,
 * `shadow-focus-control`, `shadow-popover`) scales of `styles/theme.css`. Unknown to tailwind-merge, a caller's
 * `rounded-none` would not replace `rounded-ctl`, and `shadow-focus` would be read as a
 * shadow colour.
 */
const RADII = ['ctl', 'box', 'panel'];
const SHADOWS = ['focus', 'focus-control', 'popover'];

const twMerge = extendTailwindMerge({
    extend: {
        theme: { radius: RADII, shadow: SHADOWS },
        classGroups: { 'font-size': [{ text: TYPE_STEPS }] },
    },
});

/** Joins class names; a later Tailwind utility replaces an earlier one it conflicts with. */
export function cn(...classes: ClassValue[]): string {
    return twMerge(clsx(classes));
}
