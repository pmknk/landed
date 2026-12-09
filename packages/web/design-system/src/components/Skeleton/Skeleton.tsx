import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export type SkeletonProps = ComponentProps<'span'>;

/**
 * A shimmering placeholder for content still loading (`m-skel`). Decorative: hidden
 * from assistive technology, so the page announces loading in words elsewhere (a status region
 * or `aria-busy` on the container). Size it with classes; it is a block by default.
 */
export function Skeleton({ className, ...props }: SkeletonProps) {
    return (
        <span
            aria-hidden="true"
            data-slot="skeleton"
            className={cn('m-skel block h-3 rounded-sm', className)}
            {...props}
        />
    );
}
