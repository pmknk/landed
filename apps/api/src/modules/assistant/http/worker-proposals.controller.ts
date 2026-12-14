import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Param,
    Post,
    UseGuards,
} from '@nestjs/common';
import { isWorkerMcpServerGone, type ProposalCheck } from '@landed/contracts';
import { GetInstruction, ListInstructions, ListMcpServers } from '@landed/library';
import { ListPipelines } from '@landed/pipeline';
import { GetProject, ListProjects, ListWorkspaceRepositories } from '@landed/project';
import { ChatReadModel, type ChatToolAnswer } from '@landed/run';
import { ListPages, type AuthenticatedWorker } from '@landed/worker';
import { Public } from '../../../common/auth/public.decorator';
import { CurrentWorker } from '../../worker/http/current-worker.decorator';
import { WorkerTokenGuard } from '../../worker/http/worker-token.guard';
import { ProposalsService } from '../proposals/proposals.service';

/**
 * The worker's side of Ask AI's proposals, for a running `chat` job only (as its person): the
 * check of a proposal Claude makes, and the reads it needs that the run context does not serve
 * (Landed instructions, pages, a project's settings). Nothing here changes anything.
 */
@Controller('worker-api/jobs/:jobId/chat')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerProposalsController {
    constructor(
        private readonly read: ChatReadModel,
        private readonly proposals: ProposalsService,
        private readonly listInstructions: ListInstructions,
        private readonly getInstruction: GetInstruction,
        private readonly listPages: ListPages,
        private readonly getProject: GetProject,
        private readonly listProjects: ListProjects,
        private readonly listPipelines: ListPipelines,
        private readonly listRepositories: ListWorkspaceRepositories,
        private readonly listMcpServers: ListMcpServers,
    ) {}

    /**
     * The workspace's MCP servers: name, how they are reached, secrets by name only, and the
     * tools their last "Test connection" listed (with read-only / destructive hints).
     */
    @Get('mcp-servers')
    async mcpServers(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
    ): Promise<ChatToolAnswer> {
        const asker = await this.read.askerOf({ worker, jobId });
        const { servers, workerServers } = await this.listMcpServers.execute(asker);
        return {
            // Servers from workers: names and tools only. Their commands, URLs, env and headers
            // never leave the worker's machine.
            // A server no worker reports any more is left out: it cannot be used.
            workerServers: workerServers
                .filter((server) => !isWorkerMcpServerGone(server))
                .map((server) => ({
                    id: server.id,
                    name: server.name,
                    source: 'worker',
                    enabledForAgents: server.enabled,
                    on: server.hosts.map(({ workerName, scope }) => `${workerName} (${scope})`),
                    // Each worker's last check, by Claude Code itself where it answered: connected,
                    // needsSignIn (a person signs in with `claude` → /mcp there), failed (why) or
                    // unchecked.
                    status: server.hosts.map(
                        ({
                            workerName,
                            status,
                            statusReason,
                            statusSource,
                            toolCount,
                            runTools,
                        }) => ({
                            worker: workerName,
                            status,
                            by: statusSource,
                            reason: statusReason,
                            toolCount: toolCount ?? runTools?.length ?? null,
                        }),
                    ),
                    tools:
                        server.tools?.map(({ name, description, annotations }) => ({
                            name,
                            description: description.slice(0, 300),
                            readOnly: annotations?.readOnlyHint ?? null,
                            destructive: annotations?.destructiveHint ?? null,
                        })) ?? null,
                })),
            servers: servers.map((server) => ({
                id: server.id,
                name: server.name,
                description: server.description,
                transport: server.transport,
                command: server.command,
                args: server.args,
                url: server.url,
                env: server.env.map(({ name, value }) => ({
                    name,
                    value: typeof value === 'string' ? value : { secret: value.secret },
                })),
                headers: server.headers.map(({ name, value }) => ({
                    name,
                    value: typeof value === 'string' ? value : { secret: value.secret },
                })),
                readOnlyTools: server.readOnlyTools,
                tools:
                    server.tools?.map(({ name, description, annotations }) => ({
                        name,
                        description: description.slice(0, 300),
                        readOnly: annotations?.readOnlyHint ?? null,
                        destructive: annotations?.destructiveHint ?? null,
                    })) ?? null,
                toolsCheckedAt: server.toolsCheckedAt,
                toolsError: server.toolsError,
            })),
        };
    }

    @Post('proposals/check')
    @HttpCode(HttpStatus.OK)
    async check(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Body() body: unknown,
    ): Promise<ProposalCheck> {
        const asker = await this.read.askerOf({ worker, jobId });
        return this.proposals.check(asker, body);
    }

    @Get('instructions')
    async instructions(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
    ): Promise<ChatToolAnswer> {
        const asker = await this.read.askerOf({ worker, jobId });
        const { instructions } = await this.listInstructions.execute(asker);
        return {
            instructions: instructions.map(({ id, name, version, body }) => ({
                id,
                name,
                version,
                length: body.length,
            })),
        };
    }

    @Get('instructions/:instructionId')
    async instruction(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('instructionId') instructionId: string,
    ): Promise<ChatToolAnswer> {
        const asker = await this.read.askerOf({ worker, jobId });
        const { instructions } = await this.listInstructions.execute(asker);
        const found = instructions.find(
            ({ id, name }) => id === instructionId || name === instructionId,
        );
        if (found === undefined) return { error: `There is no instruction ${instructionId}.` };
        return {
            instruction: await this.getInstruction.execute({ ...asker, instructionId: found.id }),
        };
    }

    @Get('pages')
    async pages(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
    ): Promise<ChatToolAnswer> {
        const asker = await this.read.askerOf({ worker, jobId });
        const { pages } = await this.listPages.execute(asker);
        return {
            pages: pages.map(({ id, name, title, description, source }) => ({
                id,
                name,
                title,
                description,
                source: source.kind,
            })),
        };
    }

    /** A project's settings, by id or key: ticket types, memory policy, repositories, pipelines. */
    @Get('projects/:project/settings')
    async project(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Param('jobId') jobId: string,
        @Param('project') wanted: string,
    ): Promise<ChatToolAnswer> {
        const asker = await this.read.askerOf({ worker, jobId });
        const { projects } = await this.listProjects.execute(asker);
        const found = projects.find(
            ({ id, key }) => id === wanted || key.toUpperCase() === wanted.toUpperCase(),
        );
        if (found === undefined) return { error: `There is no project ${wanted}.` };
        const project = await this.getProject.execute({ ...asker, projectId: found.id });
        const repositories = await this.listRepositories.execute(asker);
        const { pipelines } = await this.listPipelines.execute({ ...asker, projectId: found.id });
        return {
            project: {
                id: project.id,
                key: project.key,
                name: project.name,
                description: project.description,
                version: project.version,
                ticketTypes: project.ticketTypes,
                agentMemories: project.agentMemories,
                maxSpendPerTicketUsd: project.maxSpendPerTicketUsd,
                repositories: project.repositoryIds.map(
                    (id) => repositories.find((one) => one.id === id)?.key ?? id,
                ),
            },
            pipelines: pipelines.map(({ id, name, description, isDefault, version }) => ({
                id,
                name,
                description,
                isDefault,
                version,
            })),
            workspaceRepositories: repositories.map(({ key, name }) => ({ key, name })),
        };
    }
}
