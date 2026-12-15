import type {
    CreateAgent,
    CreateBlock,
    CreateInstruction,
    CreateMcpServer,
    CreateMemory,
    CreateSkill,
    DeleteMcpServer,
    DeleteAgent,
    DeleteBlock,
    DeleteInstruction,
    DeleteMemory,
    DeleteSkill,
    GetAgent,
    GetBlock,
    GetInstruction,
    GetMemory,
    GetSkill,
    SetMemoryStatus,
    UpdateAgent,
    UpdateBlock,
    UpdateInstruction,
    UpdateMemory,
    UpdateSkill,
} from '@landed/library';
import type {
    CreatePipeline,
    DeletePipeline,
    GetPipeline,
    ListPipelines,
    SavePipeline,
    SetDefaultPipeline,
    UpdatePipeline,
} from '@landed/pipeline';
import type { GetProject, ListWorkspaceRepositories, UpdateProject } from '@landed/project';
import type {
    ActOnInboxItem,
    ActOnTicket,
    AnswerInboxItem,
    CreateTicket,
    DeleteDraft,
    EditDraft,
    GetInboxItem,
    GetTicket,
    Library,
    Memories,
    People,
    Projects,
    RerunStep,
    SetPinAgents,
    StartTicket,
    TicketRepository,
    UpdateTicketByPerson,
    Workers,
    CreateTestRun,
    GetTestRun,
} from '@landed/run';
import type { AddPage, UpdatePageContent } from '@landed/worker';

/** The use cases proposals apply with, each called as the person, as the UI calls them. */
export interface ProposalDeps {
    readonly library: Library;
    readonly people: People;
    readonly projects: Projects;
    readonly memories: Memories;
    readonly tickets: TicketRepository;
    readonly getBlock: GetBlock;
    readonly createBlock: CreateBlock;
    readonly updateBlock: UpdateBlock;
    readonly deleteBlock: DeleteBlock;
    readonly getInstruction: GetInstruction;
    readonly createInstruction: CreateInstruction;
    readonly updateInstruction: UpdateInstruction;
    readonly deleteInstruction: DeleteInstruction;
    readonly getMemory: GetMemory;
    readonly createMemory: CreateMemory;
    readonly updateMemory: UpdateMemory;
    readonly setMemoryStatus: SetMemoryStatus;
    readonly deleteMemory: DeleteMemory;
    readonly getAgent: GetAgent;
    readonly createAgent: CreateAgent;
    readonly updateAgent: UpdateAgent;
    readonly createMcpServer: CreateMcpServer;
    readonly deleteMcpServer: DeleteMcpServer;
    readonly deleteAgent: DeleteAgent;
    readonly getSkill: GetSkill;
    readonly createSkill: CreateSkill;
    readonly updateSkill: UpdateSkill;
    readonly deleteSkill: DeleteSkill;
    readonly addPage: AddPage;
    readonly updatePageContent: UpdatePageContent;
    readonly getProject: GetProject;
    readonly updateProject: UpdateProject;
    readonly listRepositories: ListWorkspaceRepositories;
    readonly getPipeline: GetPipeline;
    readonly listPipelines: ListPipelines;
    readonly createPipeline: CreatePipeline;
    readonly updatePipeline: UpdatePipeline;
    readonly setDefaultPipeline: SetDefaultPipeline;
    readonly deletePipeline: DeletePipeline;
    readonly savePipeline: SavePipeline;
    readonly createTicket: CreateTicket;
    readonly startTicket: StartTicket;
    readonly actOnTicket: ActOnTicket;
    readonly rerunStep: RerunStep;
    readonly editDraft: EditDraft;
    readonly deleteDraft: DeleteDraft;
    readonly setPinAgents: SetPinAgents;
    readonly getTicket: GetTicket;
    readonly getInboxItem: GetInboxItem;
    readonly answerInboxItem: AnswerInboxItem;
    readonly actOnInboxItem: ActOnInboxItem;
    readonly updateTicketByPerson: UpdateTicketByPerson;
    /** The workspace's workers (which machines show their agents and skills). */
    readonly workers: Workers;
    /** Machine writes (`writeGlobal`), as the person, and their outcome. */
    readonly createTestRun: CreateTestRun;
    readonly getTestRun: GetTestRun;
    /** Tells the Run tab's live log that a ticket moved. */
    readonly notifyTicket: (ticketId: string) => void;
}
