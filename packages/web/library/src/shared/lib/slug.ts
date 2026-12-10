/** A folder name from any text: lower-case letters, digits and single hyphens. */
export function slugOf(text: string): string {
    return text
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64)
        .replace(/-+$/g, '');
}

/** `base`, or `base-2`, `base-3`… : the first that is not taken. */
export function freeName(base: string, taken: ReadonlySet<string>): string {
    if (!taken.has(base)) return base;
    for (let n = 2; ; n += 1) {
        const candidate = `${base.slice(0, 60)}-${n}`;
        if (!taken.has(candidate)) return candidate;
    }
}
