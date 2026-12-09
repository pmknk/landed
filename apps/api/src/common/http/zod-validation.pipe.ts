import { UnprocessableEntityException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** One refused field: where it is and the zod issue code; no message, no echoed input. */
export interface ValidationIssue {
    readonly path: string[];
    readonly code: string;
}

/** Parses a request part with a schema from `@landed/contracts`; refuses with 422 `{ issues }`, as the web client expects. */
export class ZodValidationPipe<Schema extends z.ZodType>
    implements PipeTransform<unknown, z.output<Schema>>
{
    constructor(private readonly schema: Schema) {}

    transform(value: unknown): z.output<Schema> {
        const parsed = this.schema.safeParse(value);
        if (parsed.success) return parsed.data;
        const issues: ValidationIssue[] = parsed.error.issues.map(({ path, code }) => ({
            path: path.map(String),
            code,
        }));
        throw new UnprocessableEntityException({ issues });
    }
}
