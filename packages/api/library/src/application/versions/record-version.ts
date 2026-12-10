import type { Clock } from '@landed/kernel';
import type { LibraryItemKind } from '@landed/contracts';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';

/** What a save needs to record its version: the history, people's names and the clock. */
export interface VersionRecording {
    readonly history?: VersionHistory;
    readonly people?: People;
    readonly clock: Clock;
}

/** Records a saved item's view as its version, with who saved it; without a history, nothing. */
export async function recordVersion(
    deps: VersionRecording,
    kind: LibraryItemKind,
    input: { readonly userId: string; readonly workspaceId: string },
    view: { readonly id: string; readonly version: number },
): Promise<void> {
    if (deps.history === undefined) return;
    await deps.history.record({
        kind,
        itemId: view.id,
        workspaceId: input.workspaceId,
        version: view.version,
        snapshot: JSON.parse(JSON.stringify(view)) as Record<string, unknown>,
        savedBy: input.userId,
        savedByName: (await deps.people?.nameOf(input.userId)) ?? null,
        savedAt: deps.clock.now(),
    });
}
