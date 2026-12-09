import { createContext, use, type ReactNode, type RefObject } from 'react';

/** The root layout's handle on `<main>`, for the skip link and the focus after navigation. */
export const MainRefContext = createContext<RefObject<HTMLElement | null> | null>(null);

export interface MainLandmarkProps {
    readonly className?: string;
    readonly children: ReactNode;
}

/**
 * The page's one `<main id="main">`, the skip link's target. The root layout draws it around
 * every page; a page whose route sets `staticData.ownLandmarks` draws it itself, between its
 * own header and footer, and the root layout still finds it through `MainRefContext`.
 */
export function MainLandmark({ className, children }: MainLandmarkProps) {
    const ref = use(MainRefContext);
    return (
        <main id="main" ref={ref} tabIndex={-1} className={className}>
            {children}
        </main>
    );
}
