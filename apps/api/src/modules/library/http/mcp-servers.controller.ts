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
import {
    CreateMcpServer,
    DeleteMcpServer,
    GetMcpServer,
    ListMcpServers,
    UpdateMcpServer,
} from '@landed/library';
import {
    CreateMcpServerInput,
    UpdateMcpServerInput,
    type McpServerItem,
    type McpServerList,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's MCP servers. Every member may read them (secrets are names only); only an
 * Owner or an Admin may create, edit or delete one (a Member is refused with `403`): a server
 * runs a command or reaches a URL on the workers. To anyone outside the workspace every route
 * answers 404 `McpServerNotFound`. "Test connection" is a `listTools` test run.
 */
@Controller('workspaces/:workspaceId/mcp-servers')
export class McpServersController {
    constructor(
        private readonly listServers: ListMcpServers,
        private readonly getServer: GetMcpServer,
        private readonly createServer: CreateMcpServer,
        private readonly updateServer: UpdateMcpServer,
        private readonly deleteServer: DeleteMcpServer,
    ) {}

    /** The workspace's MCP servers, by name. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<McpServerList> {
        return this.listServers.execute({ userId, workspaceId });
    }

    @Get(':serverId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('serverId') serverId: string,
    ): Promise<McpServerItem> {
        return this.getServer.execute({ userId, workspaceId, serverId });
    }

    /** Adds a server, at version 1; `409` `McpServerNameTaken` when another has its name. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateMcpServerInput)) server: CreateMcpServerInput,
    ): Promise<McpServerItem> {
        return this.createServer.execute({ userId, workspaceId, server });
    }

    /** Saves every setting as the next version; `409` when `version` is not the stored one. */
    @Put(':serverId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('serverId') serverId: string,
        @Body(new ZodValidationPipe(UpdateMcpServerInput)) server: UpdateMcpServerInput,
    ): Promise<McpServerItem> {
        return this.updateServer.execute({ userId, workspaceId, serverId, server });
    }

    /** Removes it; agents that attached it stop attaching it. */
    @Delete(':serverId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('serverId') serverId: string,
    ): Promise<void> {
        return this.deleteServer.execute({ userId, workspaceId, serverId });
    }
}
