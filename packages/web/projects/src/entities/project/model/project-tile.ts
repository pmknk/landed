import { NavigationTileTone } from '@landed/web-shell';

const TONES: readonly NavigationTileTone[] = [
    NavigationTileTone.One,
    NavigationTileTone.Two,
    NavigationTileTone.Three,
    NavigationTileTone.Four,
];

/** A project's tile colour, the same everywhere: picked from its key. */
export function projectTone(key: string): NavigationTileTone {
    let sum = 0;
    for (const char of key) sum = (sum * 31 + char.charCodeAt(0)) % 9973;
    return TONES[sum % TONES.length] ?? NavigationTileTone.One;
}

/** The first letter of the project's name, upper-cased, for its tile. */
export const projectInitial = (name: string): string =>
    (Array.from(name.trim())[0] ?? '').toLocaleUpperCase();
