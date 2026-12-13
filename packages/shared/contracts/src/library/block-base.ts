import { z } from 'zod';

// The names every library and pipeline contract shares: a block's id and the names of inputs,
// outputs and fields. They live apart from block.schema.ts, which reads pipeline graphs (a
// sub-pipeline is a block with a graph), so that pipeline.schema.ts can read them too.

export const BlockId = z.uuid();
export type BlockId = z.infer<typeof BlockId>;

/**
 * A name a block's caller and its request or script use: an input's (`{sha}` in a request,
 * `$LANDED_IN_SHA` in a script), an output's key or an output field's. Lower-case letters,
 * digits and underscores, starting with a letter.
 */
export const BlockName = z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z][a-z0-9_]*$/);
export type BlockName = z.infer<typeof BlockName>;

/**
 * A worker secret's name, as `landed secret set <NAME>` sets it: upper-case letters, digits and
 * underscores, starting with a letter.
 */
export const SecretName = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Z][A-Z0-9_]*$/);
export type SecretName = z.infer<typeof SecretName>;

/** A tool's name on its MCP server. */
export const McpToolName = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_.-]+$/);
export type McpToolName = z.infer<typeof McpToolName>;
