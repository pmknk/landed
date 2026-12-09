import type { CSSProperties } from 'react';

/** A stagger step of the motion layer (`--d`), as the drawn pages stagger their parts. */
export const delay = (d: number) => ({ '--d': d }) as CSSProperties;
