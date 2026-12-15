import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import {
    agentDefaults,
    AnswerConductorInput,
    ConductorActionInput,
    ConductorTypeSettings,
    CreateAgentInput,
    EditConductorStepInput,
    planToGraph,
    SaveConductorPipelineInput,
    SteerConductorInput,
    StartConductorInput,
    type ConductorSessionList,
    type ConductorSessionView,
} from '@landed/contracts';
import { CreateAgent, ListSkills } from '@landed/library';
import { CreatePipeline, SavePipeline } from '@landed/pipeline';
import { ConductorRefused, ConductorUseCases, currentPlanOf } from '@landed/run';
import { z } from 'zod';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

const TypesInput = z.object({ types: z.array(ConductorTypeSettings).max(20) });
const SaveDraftInput = z.object({ name: z.string().trim().min(1).max(64) });

/**
 * Conductor (contracts `run/conductor.schema.ts`): sessions where a Planner drives a ticket.
 * Any member of the workspace reads and steers a session; Save as pipeline and Save draft agent
 * to the Library are for who may edit the project's pipelines and the Library (Owner, Admin).
 */
@Controller('workspaces/:workspaceId/conductor')
export class ConductorController {
    constructor(
        private readonly conductor: ConductorUseCases,
        private readonly createPipeline: CreatePipeline,
        private readonly savePipeline: SavePipeline,
        private readonly createAgent: CreateAgent,
        private readonly listSkills: ListSkills,
    ) {}

    @Get('sessions')
    list(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
    ): Promise<ConductorSessionList> {
        return this.conductor.list({ userId, workspaceId });
    }

    @Post('sessions')
    @HttpCode(HttpStatus.CREATED)
    start(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Body(new ZodValidationPipe(StartConductorInput)) request: StartConductorInput,
    ): Promise<ConductorSessionView> {
        return this.conductor.start({ userId, workspaceId, request });
    }

    @Get('sessions/:sessionId')
    get(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sessionId') sessionId: string,
    ): Promise<ConductorSessionView> {
        return this.conductor.get({ userId, workspaceId, sessionId });
    }

    /** The session of a ticket, by its key (`WEB-12`); 404 when it has none. */
    @Get('tickets/:key')
    byTicket(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('key') key: string,
    ): Promise<ConductorSessionView> {
        return this.conductor.byTicketKey({ userId, workspaceId, key });
    }

    @Post('sessions/:sessionId/answer')
    @HttpCode(HttpStatus.OK)
    answer(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sessionId') sessionId: string,
        @Body(new ZodValidationPipe(AnswerConductorInput)) request: AnswerConductorInput,
    ): Promise<ConductorSessionView> {
        return this.conductor.answer({ userId, workspaceId, sessionId, request });
    }

    @Post('sessions/:sessionId/steer')
    @HttpCode(HttpStatus.OK)
    steer(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sessionId') sessionId: string,
        @Body(new ZodValidationPipe(SteerConductorInput)) request: SteerConductorInput,
    ): Promise<ConductorSessionView> {
        return this.conductor.steer({ userId, workspaceId, sessionId, request });
    }

    @Post('sessions/:sessionId/steps')
    @HttpCode(HttpStatus.OK)
    editStep(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sessionId') sessionId: string,
        @Body(new ZodValidationPipe(EditConductorStepInput)) request: EditConductorStepInput,
    ): Promise<ConductorSessionView> {
        return this.conductor.editStep({ userId, workspaceId, sessionId, request });
    }

    @Post('sessions/:sessionId/actions')
    @HttpCode(HttpStatus.OK)
    act(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sessionId') sessionId: string,
        @Body(new ZodValidationPipe(ConductorActionInput)) request: ConductorActionInput,
    ): Promise<ConductorSessionView> {
        return this.conductor.act({ userId, workspaceId, sessionId, request });
    }

    /**
     * "Save as pipeline": a new pipeline of the project from the plan that ran. Steps that run
     * a draft agent not saved to the Library are left out (named in `skipped`).
     */
    @Post('sessions/:sessionId/save-pipeline')
    @HttpCode(HttpStatus.OK)
    async saveAsPipeline(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sessionId') sessionId: string,
        @Body(new ZodValidationPipe(SaveConductorPipelineInput))
        request: SaveConductorPipelineInput,
    ): Promise<ConductorSessionView> {
        const session = await this.conductor.stored({ userId, workspaceId, sessionId });
        const plan = currentPlanOf(session.state);
        if (plan === null) throw new ConductorRefused('There is no plan to save.');
        const skipped: string[] = [];
        const steps = plan.steps.flatMap((step) => {
            const ref = step.agent;
            if (ref === null || !('draft' in ref)) return [step];
            const draft = session.state.drafts.find(({ name }) => name === ref.draft);
            if (draft?.savedAgentId == null) {
                skipped.push(step.title);
                return [];
            }
            return [{ ...step, agent: { landedId: draft.savedAgentId } }];
        });
        if (steps.length === 0)
            throw new ConductorRefused('Every step runs an unsaved draft agent.');
        const ids = new Set(steps.map(({ id }) => id));
        const graph = planToGraph(
            {
                ...plan,
                steps: steps.map((step) => ({
                    ...step,
                    next: step.next.filter((one) => ids.has(one.step)),
                    loop: step.loop !== null && ids.has(step.loop.back) ? step.loop : null,
                })),
            },
            [],
        );
        const made = await this.createPipeline.execute({
            userId,
            workspaceId,
            projectId: session.projectId,
            pipeline: {
                name: request.name,
                description: `From Conductor: ${session.title}`.slice(0, 200),
                color: 'violet',
                copyOf: null,
            },
        });
        await this.savePipeline.execute({
            userId,
            workspaceId,
            projectId: session.projectId,
            pipelineId: made.id,
            pipeline: { graph, version: made.version },
        });
        return this.conductor.markPipelineSaved({
            userId,
            workspaceId,
            sessionId,
            pipeline: { id: made.id, name: made.name, skipped },
        });
    }

    /** "Save to library": a draft agent of the session becomes a Landed agent. */
    @Post('sessions/:sessionId/save-draft')
    @HttpCode(HttpStatus.OK)
    async saveDraft(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('sessionId') sessionId: string,
        @Body(new ZodValidationPipe(SaveDraftInput)) request: z.infer<typeof SaveDraftInput>,
    ): Promise<ConductorSessionView> {
        const session = await this.conductor.stored({ userId, workspaceId, sessionId });
        const draft = session.state.drafts.find(({ name }) => name === request.name);
        if (draft === undefined) throw new ConductorRefused('There is no such draft agent.');
        if (draft.savedAgentId !== null)
            throw new ConductorRefused('It is in the Library already.');
        const { skills } = await this.listSkills.execute({ userId, workspaceId });
        const made = await this.createAgent.execute({
            userId,
            workspaceId,
            agent: CreateAgentInput.parse({
                ...agentDefaults(),
                name: draft.name,
                description: draft.description || draft.why.slice(0, 300),
                model: draft.model,
                instructions: draft.instructions,
                filesAccess: draft.edits ? 'edit' : 'read',
                skills: draft.skills.flatMap((name) => {
                    const skill = skills.find((one) => one.name === name);
                    return skill === undefined ? [] : [{ kind: 'landed', skillId: skill.id }];
                }),
                template: null,
            }),
        });
        return this.conductor.markDraftSaved({
            userId,
            workspaceId,
            sessionId,
            name: draft.name,
            agentId: made.id,
        });
    }

    /** A project's ticket types that run "Dynamic (Conductor)". */
    @Get('projects/:projectId/types')
    types(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
    ) {
        return this.conductor.types({ userId, workspaceId, projectId });
    }

    @Put('projects/:projectId/types')
    saveTypes(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Body(new ZodValidationPipe(TypesInput)) request: z.infer<typeof TypesInput>,
    ) {
        return this.conductor.saveTypes({ userId, workspaceId, projectId, types: request.types });
    }
}
