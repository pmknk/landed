import type {
    BranchPrStatus,
    GlobalScan,
    ItemChange,
    RepoScan,
    RepoWriteResult,
} from '@landed/contracts';
import type { RecordGlobalScan, RecordRepoScan, RepoChanges } from '@landed/library';
import type { SkillIndexSink } from '../../domain/ports/skill-index-sink';

/**
 * Run's `SkillIndexSink` on library's public `RecordRepoScan`, `RecordGlobalScan` and
 * `RepoChanges`.
 */
export class SkillIndexSinkAcl implements SkillIndexSink {
    constructor(
        private readonly recordRepo: RecordRepoScan,
        private readonly recordGlobal: RecordGlobalScan,
        private readonly changes: RepoChanges,
    ) {}

    recordRepoScan(workspaceId: string, repositoryId: string, scan: RepoScan): Promise<void> {
        return this.recordRepo.execute({ workspaceId, repositoryId, scan });
    }

    recordGlobalScan(workspaceId: string, workerId: string, scan: GlobalScan): Promise<void> {
        return this.recordGlobal.execute({ workspaceId, workerId, scan });
    }

    recordRepoWrite(
        workspaceId: string,
        repositoryId: string,
        workerId: string,
        result: RepoWriteResult,
        title: string,
    ): Promise<void> {
        return this.changes.recordWrite({ workspaceId, repositoryId, workerId, result, title });
    }

    recordPrStatus(
        workspaceId: string,
        repositoryId: string,
        prs: readonly BranchPrStatus[],
    ): Promise<{ merged: boolean }> {
        return this.changes.recordStatus({ workspaceId, repositoryId, prs });
    }

    pendingChanges(workspaceId: string, repositoryId: string): Promise<ItemChange[]> {
        return this.changes.pending({ workspaceId, repositoryId });
    }
}
