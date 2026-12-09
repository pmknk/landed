import type { CurrentSession } from '@landed/contracts';
import { SessionExpired } from '../../domain/identity.errors';
import type { Memberships } from '../../domain/ports/memberships';
import type { UserRepository } from '../../domain/ports/user.repository';

export interface GetCurrentSessionQuery {
    /** The user of the session that was authenticated. */
    readonly userId: string;
}

/** Who the signed-in user is, with every workspace they belong to and their role. */
export class GetCurrentSession {
    constructor(private readonly deps: { users: UserRepository; memberships: Memberships }) {}

    async execute(input: GetCurrentSessionQuery): Promise<CurrentSession> {
        const [user, memberships] = await Promise.all([
            this.deps.users.get(input.userId),
            this.deps.memberships.ofUser(input.userId),
        ]);
        // A session's user is never deleted while the session is stored (a foreign key).
        if (user === null) throw new SessionExpired();

        return {
            user: { id: user.id, email: user.email.value, name: user.name },
            memberships: [...memberships],
        };
    }
}
