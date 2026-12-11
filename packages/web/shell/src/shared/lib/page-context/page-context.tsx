import {
    createContext,
    useContext,
    useEffect,
    useId,
    useMemo,
    useSyncExternalStore,
    type ReactNode,
} from 'react';

/**
 * What the shown page is about, as a domain registers it: a kind the registering domain names
 * (`agent`, `pipeline`, …), the item's id and its title. The shell keeps it without knowing any
 * domain; a feature that wants it (web-assistant's "Ask AI") reads it.
 */
export interface PageContextValue {
    readonly kind: string;
    readonly id: string;
    readonly title: string;
}

/** The registrations, the newest last: a page inside another page wins. */
class PageContextStore {
    private entries: readonly { readonly key: string; readonly value: PageContextValue }[] = [];
    private listeners = new Set<() => void>();

    subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    current = (): PageContextValue | null => this.entries.at(-1)?.value ?? null;

    set(key: string, value: PageContextValue | null): void {
        const others = this.entries.filter((entry) => entry.key !== key);
        this.entries = value === null ? others : [...others, { key, value }];
        for (const listener of this.listeners) listener();
    }
}

const PageContextStoreContext = createContext<PageContextStore | null>(null);

/** Holds the shown page's context for everything inside it: the workspace frame. */
export function PageContextProvider({ children }: { readonly children: ReactNode }) {
    const store = useMemo(() => new PageContextStore(), []);
    return (
        <PageContextStoreContext.Provider value={store}>
            {children}
        </PageContextStoreContext.Provider>
    );
}

/**
 * A domain's page says what it is about while it is shown (null while it has not loaded); the
 * registration goes when the page does. Outside a `PageContextProvider` it does nothing.
 */
export function useProvidePageContext(value: PageContextValue | null): void {
    const store = useContext(PageContextStoreContext);
    const key = useId();
    const kind = value?.kind;
    const id = value?.id;
    const title = value?.title;
    useEffect(() => {
        if (store === null) return;
        store.set(
            key,
            kind === undefined || id === undefined || title === undefined
                ? null
                : { kind, id, title },
        );
    }, [store, key, kind, id, title]);
    useEffect(() => () => store?.set(key, null), [store, key]);
}

/** The shown page's context, or null when the page registered none. */
export function usePageContext(): PageContextValue | null {
    const store = useContext(PageContextStoreContext);
    return useSyncExternalStore(
        store?.subscribe ?? noSubscribe,
        store?.current ?? noContext,
        store?.current ?? noContext,
    );
}

const noSubscribe = () => () => undefined;
const noContext = () => null;
