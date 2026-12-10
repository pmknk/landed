import type { Repository } from '@landed/contracts';

/** The repositories with these ids, in their order; ids the workspace no longer has are left out. */
export function repositoriesOf(
    ids: readonly string[],
    repositories: readonly Repository[] | undefined,
): Repository[] {
    if (repositories === undefined) return [];
    return ids.flatMap((id) => repositories.filter((repository) => repository.id === id));
}
