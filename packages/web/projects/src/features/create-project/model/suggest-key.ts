import { MAX_PROJECT_KEY_LENGTH, MIN_PROJECT_KEY_LENGTH } from '@landed/contracts';

/** How many letters a suggested key takes: `PAY` for "Payments API", `WEB` for "Web app". */
const SUGGESTED_LENGTH = 3;

/**
 * A key for a project named `name`: the first three letters A to Z of the name, accents
 * dropped, upper-cased; empty when the name has fewer than two such letters. Keys `taken` by
 * other projects get a letter more, then a letter changed, until one is free.
 */
export function suggestProjectKey(name: string, taken: ReadonlySet<string>): string {
    const letters = name
        .normalize('NFD')
        .replace(/[^A-Za-z]/g, '')
        .toUpperCase();
    if (letters.length < MIN_PROJECT_KEY_LENGTH) return '';
    for (let length = SUGGESTED_LENGTH; length <= MAX_PROJECT_KEY_LENGTH; length += 1) {
        const key = letters.slice(0, length);
        if (key.length < length && length > SUGGESTED_LENGTH) break;
        if (!taken.has(key)) return key;
    }
    const stem = letters.slice(0, SUGGESTED_LENGTH - 1);
    for (let code = 'A'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code += 1) {
        const key = stem + String.fromCharCode(code);
        if (!taken.has(key)) return key;
    }
    return letters.slice(0, SUGGESTED_LENGTH);
}

/** The folder's last part, as a name to start from: `/srv/code/web-app` → `web-app`. */
export function folderName(folder: string): string {
    const parts = folder
        .trim()
        .split(/[\\/]+/)
        .filter(Boolean);
    const last = parts[parts.length - 1] ?? '';
    return /^[A-Za-z]:$/.test(last) ? '' : last;
}
