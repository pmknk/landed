import {
    Body,
    Controller,
    Delete,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    Put,
} from '@nestjs/common';
import { CreateAgent, DeleteAgent, GetAgent, ListAgents, UpdateAgent } from '@landed/library';
import { CreateAgentInput, UpdateAgentInput, type Agent, type AgentList } from '@landed/contracts';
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
}
