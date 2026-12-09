import { useMediaQuery } from './useMediaQuery';

/**
 * True while the reader asks for reduced motion (`prefers-reduced-motion: reduce`), so a
 * component can stop a spinner. The base layer already cuts every transition and animation.
 */
export function useReducedMotion(): boolean {
    return useMediaQuery('(prefers-reduced-motion: reduce)');
}
