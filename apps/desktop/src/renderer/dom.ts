// A tiny DOM helper for the app's own pages: elements from data, never from HTML strings.

type Child = Node | string | null | undefined | false;
type Attributes = Record<string, string | boolean | undefined | ((event: Event) => void)>;

export function h(tag: string, attributes: Attributes = {}, ...children: Child[]): HTMLElement {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (value === undefined || value === false) continue;
        if (typeof value === 'function')
            element.addEventListener(name.replace(/^on/, '').toLowerCase(), value);
        else if (value === true) element.setAttribute(name, '');
        else element.setAttribute(name, value);
    }
    for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        element.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return element;
}

/** Light or dark like the system. */
export function applyTheme(): void {
    const light = window.matchMedia('(prefers-color-scheme: light)').matches;
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
}

export const logo = (small = false): HTMLElement =>
    h(
        'div',
        { class: small ? 'brand small' : 'brand' },
        h('span', { class: 'logo', 'aria-hidden': 'true' }, 'L'),
        'Landed',
    );

/** A status icon: done/ok ✓, failed/missing ✕, warn −, running spinner, pending ring. */
export function statusIcon(status: string, label: string): HTMLElement {
    const glyph =
        status === 'done' || status === 'ok'
            ? '✓'
            : status === 'failed' || status === 'missing'
              ? '✕'
              : status === 'warn'
                ? '−'
                : '';
    return h('span', { class: `icon ${status}`, role: 'img', 'aria-label': label }, glyph);
}

export const seconds = (ms: number | null): string =>
    ms === null ? '' : `${(ms / 1000).toFixed(1)}s`;
