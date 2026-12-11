import { z } from 'zod';

/** What a saved version is of: an agent, a skill, a block or an instruction. */
export const LibraryItemKind = z.enum(['agent', 'skill', 'block', 'instruction']);
export type LibraryItemKind = z.infer<typeof LibraryItemKind>;

/**
 * One saved version of an agent, a skill or a block: its number, who saved it and when, and
 * the item as it was then (its view, as the item's `GET` answers it).
 */
export const ItemVersion = z.object({
    version: z.number().int().positive(),
    savedAt: z.iso.datetime(),
    /** Who saved it, by name; null when they are not known any more. */
    savedByName: z.string().nullable(),
    snapshot: z.record(z.string(), z.json()),
});
export type ItemVersion = z.infer<typeof ItemVersion>;

/** `GET …/{agents|skills|blocks}/:id/versions`: newest first. */
export const ItemVersionList = z.object({ versions: z.array(ItemVersion) });
export type ItemVersionList = z.infer<typeof ItemVersionList>;

/**
 * `POST …/{agents|skills|blocks}/:id/versions/:version/restore`: saves that version's
 * settings as the next version. `version` is the item's current version, as for a save.
 */
export const RestoreVersionInput = z.object({ version: z.number().int().positive() });
export type RestoreVersionInput = z.infer<typeof RestoreVersionInput>;
