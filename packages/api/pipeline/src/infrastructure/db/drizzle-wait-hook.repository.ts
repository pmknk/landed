import { eq } from 'drizzle-orm';
import type { StoredWaitHook, WaitHookRepository } from '../../domain/ports/wait-hooks';
import type { PipelineDatabase } from './database';
import { waitHooks } from './schema';

/** Stores the webhooks of Wait blocks in Postgres, one statement per call. */
export class DrizzleWaitHookRepository implements WaitHookRepository {
    constructor(private readonly db: PipelineDatabase) {}

    async add(hook: StoredWaitHook): Promise<void> {
        await this.db.insert(waitHooks).values({ ...hook });
    }

    async get(token: string): Promise<StoredWaitHook | null> {
        const [row] = await this.db.select().from(waitHooks).where(eq(waitHooks.token, token));
        return row ?? null;
    }
}
