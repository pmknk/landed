import type { ReactNode } from 'react';
import { INLINE_CODE } from './text-styles';

/** Inline code in running text; also the `<code>` of `Trans` messages. */
export function Code({ children }: { readonly children?: ReactNode }) {
    return <code className={INLINE_CODE}>{children}</code>;
}
