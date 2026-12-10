import type { Clock } from '@landed/kernel';
import type { WaitHook } from '@landed/contracts';
import { WaitHookNotFound } from '../../domain/pipeline.errors';
import type { Projects } from '../../domain/ports/projects';
import type { WaitHookRepository, WaitHookSecrets } from '../../domain/ports/wait-hooks';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/pipeline-access';

interface ProjectInput {
    readonly userId: string;
    readonly workspaceId: string;
    readonly projectId: string;
}

type Deps = {
    hooks: WaitHookRepository;
    secrets: WaitHookSecrets;
    projects: Projects;
    workspaces: Workspaces;
    clock: Clock;
};

/**
 * An Owner or an Admin makes a webhook for a Wait block of the project's pipeline: a random
 * token for its URL and a random secret its calls are signed with. The block keeps the token;
 * a new one replaces its URL ("Regenerate"). Calls to an old token find no waiting ticket.
 */
export class CreateWaitHook {
    constructor(private readonly deps: Deps) {}

    async execute(input: ProjectInput): Promise<WaitHook> {
        await assertEditor(this.deps, input);
        const { token, secret } = this.deps.secrets.newHook();
        await this.deps.hooks.add({
            token,
            secret,
            workspaceId: input.workspaceId,
            projectId: input.projectId,
            createdBy: input.userId,
            createdAt: this.deps.clock.now(),
        });
        return { token, secret };
    }
}

/** An Owner or an Admin reads a webhook's secret again; `WaitHookNotFound` for another's. */
export class RevealWaitHook {
    constructor(private readonly deps: Deps) {}

    async execute(input: ProjectInput & { token: string }): Promise<WaitHook> {
        await assertEditor(this.deps, input);
        const hook = await this.deps.hooks.get(input.token);
        if (
            hook === null ||
            hook.workspaceId !== input.workspaceId ||
            hook.projectId !== input.projectId
        ) {
            throw new WaitHookNotFound();
        }
        return { token: hook.token, secret: hook.secret };
    }
}

/**
 * A webhook's secret and workspace, for the run context's check of a call's signature; no
 * member asks. Null for a token no Wait block has.
 */
export class GetWaitHookSecret {
    constructor(private readonly deps: { hooks: WaitHookRepository }) {}

    async execute(token: string): Promise<{ secret: string; workspaceId: string } | null> {
        const hook = await this.deps.hooks.get(token);
        return hook === null ? null : { secret: hook.secret, workspaceId: hook.workspaceId };
    }
}
