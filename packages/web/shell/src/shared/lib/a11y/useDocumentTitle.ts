import { useEffect } from 'react';

/** Keeps `document.title`, which lives outside React, at `title` while the page is shown. */
export function useDocumentTitle(title: string): void {
    useEffect(() => {
        document.title = title;
    }, [title]);
}
