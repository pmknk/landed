import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { Clock, EventBus, IdGenerator } from '@landed/kernel';
import {
    CreateWorkspace,
    DrizzleMembershipReadModel,
    DrizzleWorkspaceRepository,
    DrizzleWorkspaceTransaction,
    GetWorkspace,
    ListMembershipsOfUser,
    RenameWorkspace,
    WORKSPACE_TRANSACTION,
    type WorkspaceTransaction,
} from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { CLOCK, DATABASE, EVENT_BUS, IDS } from '../../common/tokens';
import { WorkspacesController } from './http/workspaces.controller';

/**
 * Wires the workspace context: creating and renaming a workspace over HTTP (JSON bodies only, so no
 * cross-site form can post to it), and what other contexts read through its public API: the
 * memberships identity shows for the current session, and the workspaces worker checks.
 */
@Module({
    controllers: [WorkspacesController],
    providers: [
        {
            provide: ListMembershipsOfUser,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) =>
                new ListMembershipsOfUser({ memberships: new DrizzleMembershipReadModel(db) }),
        },
        {
            provide: GetWorkspace,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) =>
                new GetWorkspace({ workspaces: new DrizzleWorkspaceRepository(db) }),
        },
        {
            provide: WORKSPACE_TRANSACTION,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleWorkspaceTransaction(db),
        },
        {
            provide: CreateWorkspace,
            inject: [WORKSPACE_TRANSACTION, IDS, CLOCK, EVENT_BUS],
            useFactory: (
                transaction: WorkspaceTransaction,
                ids: IdGenerator,
                clock: Clock,
                events: EventBus,
            ) => new CreateWorkspace({ transaction, ids, clock, events }),
        },
        {
            provide: RenameWorkspace,
            inject: [DATABASE, CLOCK, EVENT_BUS],
            useFactory: (db: NodePgDatabase, clock: Clock, events: EventBus) =>
                new RenameWorkspace({
                    workspaces: new DrizzleWorkspaceRepository(db),
                    clock,
                    events,
                }),
        },
    ],
    exports: [ListMembershipsOfUser, GetWorkspace],
})
export class WorkspaceModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(WorkspacesController);
    }
}
