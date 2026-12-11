import { globalPathOf, repoPathOf, type ItemKey } from '@landed/contracts';
import type { CatalogSkill } from '../../../entities/skill';

/** Where a library item can live: Landed, a repository, or a machine's `~/.claude`. */
export type ItemPlace =
    | { readonly location: 'landed' }
    | { readonly location: 'repo'; readonly repositoryId: string; readonly repositoryKey: string }
    | { readonly location: 'global'; readonly workerId: string; readonly workerName: string };

/** A place as one string, to compare and key by. */
export const placeKey = (place: ItemPlace): string =>
    place.location === 'landed'
        ? 'landed'
        : place.location === 'repo'
          ? `repo:${place.repositoryId}`
          : `global:${place.workerId}`;

export const samePlace = (a: ItemPlace, b: ItemPlace): boolean => placeKey(a) === placeKey(b);

/** Where a catalog skill lives. */
export function placeOfSkill(skill: CatalogSkill): ItemPlace {
    if (skill.location === 'repo') {
        return {
            location: 'repo',
            repositoryId: skill.repositoryId,
            repositoryKey: skill.repositoryKey,
        };
    }
    if (skill.location === 'global') {
        return { location: 'global', workerId: skill.workerId, workerName: skill.workerName };
    }
    return { location: 'landed' };
}

/**
 * Where an item is, as a person reads it: `Landed`, `hortus/.claude/skills/review` or
 * `~/.claude/skills/review`.
 */
export function itemPathAt(place: ItemPlace, item: ItemKey): string {
    if (place.location === 'repo') return `${place.repositoryKey}/${repoPathOf(item)}`;
    if (place.location === 'global') return `~/.claude/${globalPathOf(item) ?? item.name}`;
    return item.name;
}

/** A place's short name: `Landed` (as given), `hortus`, `MacBook Pro`. */
export function placeLabel(place: ItemPlace, landed: string): string {
    if (place.location === 'repo') return place.repositoryKey;
    if (place.location === 'global') return place.workerName;
    return landed;
}
