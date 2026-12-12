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
    CreateMemory,
    DeleteMemory,
    GetMemory,
    GetTicketMemory,
    ListMemories,
    ListMemoryUses,
    PinTicketMemories,
    SetMemoryStatus,
    UpdateMemory,
} from '@landed/library';
import {
    CreateMemoryInput,
    PinTicketMemoriesInput,
    SetMemoryStatusInput,
    UpdateMemoryInput,
    type Memory,
    type MemoryList,
    type MemoryUseList,
    type TicketMemory,
} from '@landed/contracts';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * A workspace's memories (contracts `library/memory.schema.ts`). Every member may read them and
 * pin them on tickets; only an Owner or an Admin may create, edit, change the status of (approve,
 * outdated) or delete one (a Member is refused with `403` `NotAllowedToEditLibrary`). Agents save
 * drafts through the worker API, not here. To anyone outside the workspace every route answers 404
 * `MemoryNotFound`, so it does not tell whether the workspace exists.
 */
@Controller('workspaces/:workspaceId/memories')
export class MemoriesController {
    constructor(
        private readonly listMemories: ListMemories,
        private readonly getMemory: GetMemory,
        private readonly createMemory: CreateMemory,
        private readonly updateMemory: UpdateMemory,
        private readonly setMemoryStatus: SetMemoryStatus,
        private readonly deleteMemory: DeleteMemory,
        private readonly listMemoryUses: ListMemoryUses,
        private readonly getTicketMemory: GetTicketMemory,
        private readonly pinTicketMemories: PinTicketMemories,
    ) {}

    /** The workspace's memories, by name, with their usage. */
    @Get()
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<MemoryList> {
        return this.listMemories.execute({ userId, workspaceId });
    }

    /** A ticket's memories: pinned, read by its runs, saved by its agents. */
    @Get('tickets/:ticketId')
    ticket(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('ticketId') ticketId: string,
    ): Promise<TicketMemory> {
        return this.getTicketMemory.execute({ userId, workspaceId, ticketId });
    }

    /** Pins exactly these memories on the ticket. */
    @Put('tickets/:ticketId/pins')
    @HttpCode(HttpStatus.OK)
    pin(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('ticketId') ticketId: string,
        @Body(new ZodValidationPipe(PinTicketMemoriesInput)) pins: PinTicketMemoriesInput,
    ): Promise<TicketMemory> {
        return this.pinTicketMemories.execute({ userId, workspaceId, ticketId, pins });
    }

    @Get(':memoryId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('memoryId') memoryId: string,
    ): Promise<Memory> {
        return this.getMemory.execute({ userId, workspaceId, memoryId });
    }

    /** The runs that had it, newest first. */
    @Get(':memoryId/uses')
    uses(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('memoryId') memoryId: string,
    ): Promise<MemoryUseList> {
        return this.listMemoryUses.execute({ userId, workspaceId, memoryId });
    }

    /** Adds a memory, at version 1; `409` `MemoryNameTaken` when another of its scope has its name. */
    @Post()
    @HttpCode(HttpStatus.CREATED)
    create(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(CreateMemoryInput)) memory: CreateMemoryInput,
    ): Promise<Memory> {
        return this.createMemory.execute({ userId, workspaceId, memory });
    }

    /** Saves every setting as the next version; `409` when `version` is not the stored one. */
    @Put(':memoryId')
    @HttpCode(HttpStatus.OK)
    update(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('memoryId') memoryId: string,
        @Body(new ZodValidationPipe(UpdateMemoryInput)) memory: UpdateMemoryInput,
    ): Promise<Memory> {
        return this.updateMemory.execute({ userId, workspaceId, memoryId, memory });
    }

    /** Approves a draft, marks it outdated, or current again. */
    @Post(':memoryId/status')
    @HttpCode(HttpStatus.OK)
    status(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('memoryId') memoryId: string,
        @Body(new ZodValidationPipe(SetMemoryStatusInput)) change: SetMemoryStatusInput,
    ): Promise<Memory> {
        return this.setMemoryStatus.execute({ userId, workspaceId, memoryId, change });
    }

    @Delete(':memoryId')
    @HttpCode(HttpStatus.NO_CONTENT)
    remove(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('memoryId') memoryId: string,
    ): Promise<void> {
        return this.deleteMemory.execute({ userId, workspaceId, memoryId });
    }
}
