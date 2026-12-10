import type { DomainError } from '@landed/kernel';
import type { People } from '../../domain/ports/people';

/** Who acts: a member of the workspace, with the name their actions are kept under. */
export interface Member {
    readonly userId: string;
    readonly name: string;
}

/**
 * The user as a member of the workspace; throws `notFound()` when they are not one, so the
 * answer does not tell whether the workspace has the thing asked for.
 */
export async function memberOf(
    people: People,
    input: { userId: string; workspaceId: string },
    notFound: () => DomainError,
): Promise<Member> {
    const name = await people.memberName(input.userId, input.workspaceId);
    if (name === null) throw notFound();
    return { userId: input.userId, name };
}
