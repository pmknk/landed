import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock, IdGenerator } from '@landed/kernel';
import { ListWorkspaceRepositories } from '@landed/project';
import {
    AddPage,
    DrizzlePageStore,
    GetPageContent,
    GetPageFrame,
    GetPageReview,
    GetWorkerPageFolders,
    HmacPageFrameTokens,
    ListPages,
    PAGE_FRAME_TOKENS,
    PAGE_REPOSITORIES,
    PAGE_STORE,
    ReceivePageBundle,
    ReviewPage,
    ServePageFile,
    SyncWorkerPages,
    UpdatePageContent,
    UpdatePagePlacements,
    WORKER_REPOSITORY,
    WORKSPACES,
    type PageDeps,
    type PageFrameTokens,
    type PageRepositories,
    type PageStore,
    type WorkerRepository,
    type Workspaces,
} from '@landed/worker';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, IDS } from '../../common/tokens';
import { ProjectModule } from '../project/project.module';
import { WorkerModule } from '../worker/worker.module';
import { PageFramesController } from './page-frames.controller';
import { PagesController } from './pages.controller';
import { WorkerPagesController } from './worker-pages.controller';

const DEPS = [
    PAGE_STORE,
    WORKER_REPOSITORY,
    WORKSPACES,
    PAGE_REPOSITORIES,
    PAGE_FRAME_TOKENS,
    IDS,
    CLOCK,
];
const depsOf = (
    pages: PageStore,
    workers: WorkerRepository,
    workspaces: Workspaces,
    repositories: PageRepositories,
    frames: PageFrameTokens,
    ids: IdGenerator,
    clock: Clock,
): PageDeps => ({ pages, workers, workspaces, repositories, frames, ids, clock });

const USE_CASES = [
    ListPages,
    AddPage,
    UpdatePagePlacements,
    GetPageContent,
    UpdatePageContent,
    GetPageReview,
    ReviewPage,
    GetPageFrame,
    ServePageFile,
    GetWorkerPageFolders,
    SyncWorkerPages,
    ReceivePageBundle,
] as const;

/**
 * Pages (the worker context's page use cases): the members' routes, the workers' sync routes
 * and the frames' file route. It reads repositories through project's public API; it is its
 * own module because project already imports worker.
 */
@Module({
    imports: [WorkerModule, ProjectModule],
    controllers: [PagesController, WorkerPagesController, PageFramesController],
    providers: [
        {
            provide: PAGE_STORE,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzlePageStore(db),
        },
        {
            provide: PAGE_FRAME_TOKENS,
            useFactory: () => new HmacPageFrameTokens(process.env['LANDED_PAGE_FRAME_KEY']),
        },
        {
            provide: PAGE_REPOSITORIES,
            inject: [ListWorkspaceRepositories],
            useFactory: (list: ListWorkspaceRepositories): PageRepositories => ({
                list: async (workspaceId) =>
                    (await list.execute({ workspaceId })).map((repository) => ({
                        id: repository.id,
                        key: repository.key,
                        mainBranch: repository.mainBranch,
                        locations: repository.locations.map(({ workerId, folder }) => ({
                            workerId,
                            folder,
                        })),
                    })),
            }),
        },
        ...USE_CASES.map((UseCase) => ({
            provide: UseCase,
            inject: DEPS,
            useFactory: (...deps: Parameters<typeof depsOf>) => new UseCase(depsOf(...deps)),
        })),
    ],
    exports: [AddPage, UpdatePageContent, UpdatePagePlacements, ListPages],
})
export class PagesModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(PagesController, WorkerPagesController);
    }
}
