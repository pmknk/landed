import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Clock, EventBus, IdGenerator } from '@landed/kernel';
import {
    Argon2idPasswordHasher,
    AuthenticateSession,
    CryptoSessionTokens,
    DrizzleIdentityTransaction,
    DrizzleSessionRepository,
    DrizzleSignInThrottle,
    DrizzleUserRepository,
    GetCurrentSession,
    IDENTITY_TRANSACTION,
    MEMBERSHIPS,
    PASSWORD_HASHER,
    SESSION_REPOSITORY,
    SESSION_TOKENS,
    SIGN_IN_THROTTLE,
    SignInWithPassword,
    SignOut,
    SignUp,
    StartLocalSession,
    USER_REPOSITORY,
    WorkspaceMembershipsAcl,
    type IdentityTransaction,
    type Memberships,
    type PasswordHasher,
    type SessionRepository,
    type SessionTokens,
    type SignInThrottle,
    type UserRepository,
} from '@landed/identity';
import { ListMembershipsOfUser } from '@landed/workspace';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { SessionGuard } from '../../common/auth/session.guard';
import type { AppConfig } from '../../common/config/config.schema';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { APP_CONFIG, CLOCK, DATABASE, EVENT_BUS, IDS } from '../../common/tokens';
import { WorkspaceModule } from '../workspace/workspace.module';
import { AuthConfigController } from './http/auth-config.controller';
import { AuthController } from './http/auth.controller';

/**
 * Wires the identity context: its adapters bound to its ports, its use cases, and the global
 * session guard, which authenticates every request through `AuthenticateSession`. Its auth
 * routes take JSON bodies only, so no cross-site form can post to them.
 */
@Module({
    imports: [WorkspaceModule],
    controllers: [AuthController, AuthConfigController],
    providers: [
        {
            provide: USER_REPOSITORY,
            inject: [DATABASE],
            useFactory: (db: NodePgDatabase) => new DrizzleUserRepository(db),
        },
        {
            provide: SESSION_REPOSITORY,
            inject: [DATABASE, CLOCK],
            useFactory: (db: NodePgDatabase, clock: Clock) =>
                new DrizzleSessionRepository(db, clock),
        },
        {
            provide: IDENTITY_TRANSACTION,
            inject: [DATABASE, CLOCK],
            useFactory: (db: NodePgDatabase, clock: Clock) =>
                new DrizzleIdentityTransaction(db, clock),
        },
        {
            provide: SIGN_IN_THROTTLE,
            inject: [DATABASE, CLOCK],
            useFactory: (db: NodePgDatabase, clock: Clock) => new DrizzleSignInThrottle(db, clock),
        },
        { provide: PASSWORD_HASHER, useFactory: () => new Argon2idPasswordHasher() },
        { provide: SESSION_TOKENS, useClass: CryptoSessionTokens },
        {
            provide: SignInWithPassword,
            inject: [
                USER_REPOSITORY,
                SESSION_REPOSITORY,
                PASSWORD_HASHER,
                SESSION_TOKENS,
                CLOCK,
                IDS,
                EVENT_BUS,
                SIGN_IN_THROTTLE,
                IDENTITY_TRANSACTION,
            ],
            useFactory: (
                users: UserRepository,
                sessions: SessionRepository,
                hasher: PasswordHasher,
                tokens: SessionTokens,
                clock: Clock,
                ids: IdGenerator,
                events: EventBus,
                throttle: SignInThrottle,
                transaction: IdentityTransaction,
            ) =>
                new SignInWithPassword({
                    users,
                    sessions,
                    hasher,
                    tokens,
                    clock,
                    ids,
                    events,
                    throttle,
                    transaction,
                }),
        },
        {
            provide: SignUp,
            inject: [
                SESSION_REPOSITORY,
                PASSWORD_HASHER,
                SESSION_TOKENS,
                CLOCK,
                IDS,
                EVENT_BUS,
                IDENTITY_TRANSACTION,
                APP_CONFIG,
            ],
            useFactory: (
                sessions: SessionRepository,
                hasher: PasswordHasher,
                tokens: SessionTokens,
                clock: Clock,
                ids: IdGenerator,
                events: EventBus,
                transaction: IdentityTransaction,
                config: AppConfig,
            ) =>
                new SignUp({
                    sessions,
                    hasher,
                    tokens,
                    clock,
                    ids,
                    events,
                    transaction,
                    signUpOpen: config.signup,
                }),
        },
        {
            provide: MEMBERSHIPS,
            inject: [ListMembershipsOfUser],
            useFactory: (list: ListMembershipsOfUser) => new WorkspaceMembershipsAcl(list),
        },
        {
            provide: AuthenticateSession,
            inject: [SESSION_REPOSITORY, SESSION_TOKENS],
            useFactory: (sessions: SessionRepository, tokens: SessionTokens) =>
                new AuthenticateSession({ sessions, tokens }),
        },
        {
            provide: GetCurrentSession,
            inject: [USER_REPOSITORY, MEMBERSHIPS],
            useFactory: (users: UserRepository, memberships: Memberships) =>
                new GetCurrentSession({ users, memberships }),
        },
        {
            provide: SignOut,
            inject: [SESSION_REPOSITORY, SESSION_TOKENS, EVENT_BUS],
            useFactory: (sessions: SessionRepository, tokens: SessionTokens, events: EventBus) =>
                new SignOut({ sessions, tokens, events }),
        },
        {
            // Only Landed Desktop's module uses it (`/api/desktop/session`).
            provide: StartLocalSession,
            inject: [USER_REPOSITORY, SESSION_REPOSITORY, SESSION_TOKENS, CLOCK, IDS, EVENT_BUS],
            useFactory: (
                users: UserRepository,
                sessions: SessionRepository,
                tokens: SessionTokens,
                clock: Clock,
                ids: IdGenerator,
                events: EventBus,
            ) => new StartLocalSession({ users, sessions, tokens, clock, ids, events }),
        },
        { provide: APP_GUARD, useClass: SessionGuard },
    ],
    exports: [GetCurrentSession, AuthenticateSession, StartLocalSession],
})
export class IdentityModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(AuthController);
    }
}
