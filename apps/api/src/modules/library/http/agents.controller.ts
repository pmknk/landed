import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    ParseIntPipe,
    Post,
    Put,
} from '@nestjs/common';
import {
    CreateAgent,
    DeleteAgent,
    GetAgent,
    ListAgents,
    UpdateAgent,
    ListVersions,
    RestoreVersion,
} from '@landed/library';
import {
    CreateAgentInput,
    UpdateAgentInput,
    type Agent,
    type AgentList,
    RestoreVersionInput,
    type ItemVersionList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's agents. Every member may read them; only an Owner or an Admin may create,
 * edit or delete one (a Member is refused with `403`). To anyone outside the workspace every
 * route answers 404 `AgentNotFound`, so it does not tell whether the workspace exists.
 */
@Controller('workspaces/:workspaceId/agents')
export class AgentsController {
    constructor(
        private readonly listAgents: ListAgents,
        private readonly getAgent: GetAgent,
        private readonly createAgent: CreateAgent,
        private readonly updateAgent: UpdateAgent,
        private readonly deleteAgent: DeleteAgent,
        private readonly listVersions: ListVersions,
        private readonly restoreVersion: RestoreVersion,
    ) {}

    /** The workspace's agents, by name. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<AgentList> {
        return this.listAgents.execute({ userId, workspaceId });
    }

    @Get(':agentId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('agentId') agentId: string,
    ): Promise<Agent> {
        return this.getAgent.execute({ userId, workspaceId, agentId });
    }

    /** Adds an agent, at version 1. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateAgentInput)) agent: CreateAgentInput,
    ): Promise<Agent> {
        return this.createAgent.execute({ userId, workspaceId, agent });
    }

    /** Saves every setting as the next version; `409` when `version` is not the stored one. */
    @Put(':agentId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('agentId') agentId: string,
        @Body(new ZodValidationPipe(UpdateAgentInput)) agent: UpdateAgentInput,
    ): Promise<Agent> {
        return this.updateAgent.execute({ userId, workspaceId, agentId, agent });
    }

    @Delete(':agentId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('agentId') agentId: string,
    ): Promise<void> {
        return this.deleteAgent.execute({ userId, workspaceId, agentId });
    }

    /** Its saved versions, newest first, with who saved each and when. */
    @Get(':agentId/versions')
    versions(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('agentId') itemId: string,
    ): Promise<ItemVersionList> {
        return this.listVersions.execute({ userId, workspaceId, kind: 'agent', itemId });
    }

    /**
     * Saves an earlier version's settings as the next version; `version` in the body is the
     * current one (`409` when it moved on), `404` `VersionNotFound` for a version not saved.
     */
    @Post(':agentId/versions/:version/restore')
    @HttpCode(HttpStatus.OK)
    restore(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('agentId') itemId: string,
        @Param('version', ParseIntPipe) restore: number,
        @Body(new ZodValidationPipe(RestoreVersionInput)) body: RestoreVersionInput,
    ): Promise<Agent> {
        return this.restoreVersion.execute({
            userId,
            workspaceId,
            kind: 'agent',
            itemId,
            restore,
            current: body.version,
        }) as Promise<Agent>;
    }
}
