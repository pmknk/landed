import type { GetCurrentSession } from '@landed/identity';
import type { People } from '../../domain/ports/people';

/**
 * Library's `People` port on identity's public `GetCurrentSession`: the anti-corruption layer
 * that copies only a user's name.
 */
export class PeopleNamesAcl implements People {
    constructor(private readonly getCurrentSession: GetCurrentSession) {}

    async nameOf(userId: string): Promise<string | null> {
        try {
            const session = await this.getCurrentSession.execute({ userId });
            return session.user.name.trim() || session.user.email;
        } catch {
            return null;
        }
    }
}
