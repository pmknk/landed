import type { GlobalScan, RepoScan } from '@landed/contracts';
import type { RecordGlobalScan, RecordRepoScan } from '@landed/library';
import type { SkillIndexSink } from '../../domain/ports/skill-index-sink';

/** Run's `SkillIndexSink` on library's public `RecordRepoScan` and `RecordGlobalScan`. */
export class SkillIndexSinkAcl implements SkillIndexSink {
    constructor(
        private readonly recordRepo: RecordRepoScan,
        private readonly recordGlobal: RecordGlobalScan,
    ) {}

    recordRepoScan(workspaceId: string, repositoryId: string, scan: RepoScan): Promise<void> {
        return this.recordRepo.execute({ workspaceId, repositoryId, scan });
    }

    recordGlobalScan(workspaceId: string, workerId: string, scan: GlobalScan): Promise<void> {
        return this.recordGlobal.execute({ workspaceId, workerId, scan });
    }
}
