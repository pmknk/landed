import type { Clock, IdGenerator } from '@landed/kernel';
import {
    AcknowledgeSteerInput,
    agentDefaults,
    AnswerConductorInput,
    AskQuestionInput,
    catalogOfLibrary,
    ConductorActionInput,
    ConductorState,
    ConductorTool,
    DEFAULT_CONDUCTOR_LIMITS,
    EditConductorStepInput,
    JobKind,
    planChanges,
    planToGraph,
    planUsesDrafts,
    pipelineProblems,
    ProposePlanInput,
    ProposeReplanInput,
    ReportDoneInput,
    ReportUnderstandingInput,
    SteerConductorInput,
    StartConductorInput,
    ConductorDraftAgent,
    TESTS_FAILURES_FIELD,
    TESTS_SUMMARY_FIELD,
    type Agent,
    type ConductorPlan,
    type ConductorSessionList,
    type ConductorSessionView,
    type ConductorStepRun,
    type ConductorToolAnswer,
    type ConductorTurnKind,
    ConductorTypeSettings,
    type JobProject,
    type PipelineNode,
    type JobRepository as JobRepositorySpec,
    type TicketLibrary,
    type WorkerJob,
} from '@landed/contracts';
import { z } from 'zod';
import { ChatConversation, ChatKind, ChatMessage } from '../../domain/chat/chat.aggregate';
import { ConductorSession } from '../../domain/conductor/conductor-session';
import { Job } from '../../domain/job/job.aggregate';
import type { Library } from '../../domain/ports/library';
import type { People } from '../../domain/ports/people';
import type { Pipelines } from '../../domain/ports/pipelines';
import type { Projects } from '../../domain/ports/projects';
import type { Repositories } from '../../domain/ports/repositories';
import type { RunScope, RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { JobRepository } from '../../domain/ports/job.repository';
import type { Workers } from '../../domain/ports/workers';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import {
    ConductorNotFound,
    ConductorRefused,
    JobNotFound,
    JobOver,
    WorkerOffline,
} from '../../domain/run.errors';
import { memberOf } from '../access/run-access';
import { placedItems } from '../chat/library-places';
import { advance } from '../engine/carry-out';
import {
    catalogOf,
    libraryUsedBy,
    snapshotFor,
    ticketReposOf,
} from '../tickets/create-ticket.use-case';
import type { CreateTicket } from '../tickets/create-ticket.use-case';
import { recordPartialUsage } from '../usage/record-usage';
import { jobOfWorker, type CallingWorker } from '../worker-jobs/worker-job-access';
import {
    answerText,
    doneText,
    askChangesText,
    planLine,
    replanText,
    sessionHeader,
    startText,
    steerText,
    stepsOf,
    withMoment,
    type KnownAgent,
} from './conductor-text';

const Id = z.uuid();

/** The Planner's limits per turn: turns and spend (capped by what the session has left). */
const PLANNER_TURNS = 60;
const PLANNER_TURN_USD = 3;
/** The branch a Planner job names: it works on none. */
const PLANNER_BRANCH = 'landed/conductor';

type Asker = { userId: string; workspaceId: string };

/** The ticket statuses after which the Planner is asked about a failed step. */
const FAILED_STOP = new Set([
    'unwiredOutput',
    'jobFailed',
    'invalidOutput',
    'loopLimit',
    'lostJob',
    'conditionError',
    'waitFailed',
    'noBlocks',
]);

export interface ConductorDeps {
    readonly transaction: RunTransaction;
    readonly tickets: TicketRepository;
    readonly jobs: JobRepository;
    readonly people: People;
    readonly projects: Projects;
    readonly repositories: Repositories;
    readonly workers: Workers;
    readonly library: Library;
    readonly createTicket: CreateTicket;
    readonly pipelines: Pipelines;
    readonly clock: Clock;
    readonly ids: IdGenerator;
}

/**
 * Conductor (dynamic pipelines): sessions where a Planner drives a ticket. A session's Planner
 * turns are `chat` jobs of its conversation (kind `conductor`), one at a time (later turns wait
 * in `pending`). Its tools record understanding, questions, plans, replans, draft agents and
 * steer acknowledgements here. An approved plan becomes the ticket's pipeline copy, run by the
 * run engine; the scheduler (`tick`) brings the Planner back when a step fails and ends the
 * session when the ticket is done. Limits are checked here: at any of them the session waits for
 * a person, in every mode. Any member of the workspace reads and steers a session; Library
 * change sets of its conversation are applied by the person who started it.
 */
export class ConductorUseCases {
    constructor(private readonly deps: ConductorDeps) {}

    // ---------------------------------------------------------------- person actions

    async start(input: Asker & { request: StartConductorInput }): Promise<ConductorSessionView> {
        const member = await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const request = StartConductorInput.parse(input.request);
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            request.projectId,
        );
        const online = await this.deps.workers.isOnline(
            input.userId,
            input.workspaceId,
            request.workerId,
        );
        if (!online) throw new WorkerOffline();
        let ticketNumber = request.ticketNumber;
        if (ticketNumber !== null) {
            const ticket = await this.deps.tickets.getByNumber(
                input.workspaceId,
                project.id,
                ticketNumber,
            );
            if (ticket === null)
                throw new ConductorRefused('There is no such ticket in the project.');
            const existing = await this.deps.transaction.runLocked(`ticket:${ticket.id}`, (scope) =>
                scope.conductor.getByTicket(ticket.id),
            );
            if (existing !== null) return this.view(input, existing.id);
            if (!ticket.isDraft && !ticket.finished) {
                throw new ConductorRefused(
                    'The ticket runs its pipeline now: stop it first, then open it in Conductor.',
                );
            }
        } else {
            const title = titleOf(request.goal);
            const description = [
                request.goal,
                request.jiraKey ? `\nJira: ${request.jiraKey}` : '',
                request.designUrl ? `\nDesign: ${request.designUrl}` : '',
            ].join('');
            const created = await this.deps.createTicket.execute({
                userId: input.userId,
                workspaceId: input.workspaceId,
                projectId: project.id,
                ticket: {
                    title,
                    description,
                    type: request.type,
                    labels: ['conductor'],
                    repos: request.repos,
                    start: false,
                    pipelineId: null,
                    memoryIds: [],
                    parentNumber: null,
                    chatId: null,
                    pinAgents: false,
                },
            });
            ticketNumber = created.number;
        }
        const ticket = await this.deps.tickets.getByNumber(
            input.workspaceId,
            project.id,
            ticketNumber,
        );
        if (ticket === null) throw new ConductorNotFound();
        const now = this.deps.clock.now();
        const sessionId = this.deps.ids.next();
        const conversationId = this.deps.ids.next();
        const settings = await this.typeSettingsOf(input, project.id, ticket.type);
        let state: ConductorState = ConductorState.parse({
            goal: request.goal,
            jiraKey: request.jiraKey,
            designUrl: request.designUrl,
            mode: request.ticketNumber === null || settings === null ? request.mode : settings.mode,
            limits: settings?.limits ?? DEFAULT_CONDUCTOR_LIMITS,
            allowDraftAgents: settings?.allowDraftAgents ?? true,
            status: 'planning',
        });
        state = withMoment(state, {
            id: this.deps.ids.next(),
            kind: 'goal',
            at: now,
            text: request.goal,
        });
        await this.deps.transaction.runLocked(`ticket:${ticket.id}`, async (scope) => {
            if ((await scope.conductor.getByTicket(ticket.id)) !== null) return;
            const conversation = ChatConversation.startConductor({
                id: conversationId,
                workspaceId: input.workspaceId,
                userId: input.userId,
                title: ticket.title,
                workerId: request.workerId,
                now,
            });
            await scope.chats.addConversation(conversation);
            const session = ConductorSession.create({
                id: sessionId,
                workspaceId: input.workspaceId,
                projectId: project.id,
                ticketId: ticket.id,
                conversationId,
                workerId: request.workerId,
                userId: input.userId,
                userName: member.name,
                title: ticket.title,
                state,
                createdAt: now,
            });
            await scope.conductor.add(session);
            const header = await this.headerOf(session, ticket, state);
            const next = await this.queueTurn(scope, session, state, {
                kind: 'start',
                text: startText(header, state),
                ref: null,
            });
            session.update(next, now);
            await scope.conductor.save(session);
        });
        const made = await this.deps.transaction.runLocked(`ticket:${ticket.id}`, (scope) =>
            scope.conductor.getByTicket(ticket.id),
        );
        if (made === null) throw new ConductorNotFound();
        return this.view(input, made.id);
    }

    private async typeSettingsOf(
        _asker: Asker,
        projectId: string,
        type: string | null,
    ): Promise<ConductorTypeSettings | null> {
        if (type === null) return null;
        const types = await this.deps.transaction.runLocked(
            `conductor-types:${projectId}`,
            (scope) => scope.conductor.typesOf(projectId),
        );
        return types.find((one) => one.type.toLowerCase() === type.toLowerCase()) ?? null;
    }

    /**
     * A ticket of a "Dynamic (Conductor)" type started from the normal UI: its session starts
     * with the type's mode and limits, the Planner on an online worker that has the ticket's
     * repositories (else the first online one). The ticket stays a draft until a plan runs.
     */
    async startForTicket(
        input: Asker & { projectId: string; number: number },
    ): Promise<ConductorSessionView> {
        const ticket = await this.deps.tickets.getByNumber(
            input.workspaceId,
            input.projectId,
            input.number,
        );
        if (ticket === null) throw new ConductorNotFound();
        const settings = await this.typeSettingsOf(input, input.projectId, ticket.type);
        const [workers, repositories] = await Promise.all([
            this.deps.workers.list(input.workspaceId),
            this.deps.repositories.list(input.workspaceId),
        ]);
        const online = workers.filter(({ online: on }) => on);
        const hasAll = (workerId: string) =>
            ticket.repos.every(
                (key) =>
                    repositories
                        .find((one) => one.key === key)
                        ?.locations.some((one) => one.workerId === workerId) === true,
            );
        const worker = online.find(({ id }) => hasAll(id)) ?? online[0];
        if (worker === undefined) throw new WorkerOffline();
        return this.start({
            ...input,
            request: StartConductorInput.parse({
                projectId: input.projectId,
                goal: [ticket.title, ticket.description]
                    .filter((one) => one.trim() !== '')
                    .join('\n\n'),
                ticketNumber: ticket.number,
                workerId: worker.id,
                mode: settings?.mode ?? 'approve',
            }),
        });
    }

    /** A project's ticket types that run "Dynamic (Conductor)", for any member. */
    async types(input: Asker & { projectId: string }): Promise<ConductorTypeSettings[]> {
        await memberOf(this.deps.people, input, () => new ConductorNotFound());
        await this.deps.projects.get(input.userId, input.workspaceId, input.projectId);
        return [
            ...(await this.deps.transaction.runLocked(
                `conductor-types:${input.projectId}`,
                (scope) => scope.conductor.typesOf(input.projectId),
            )),
        ];
    }

    /** An Owner or an Admin sets which ticket types run "Dynamic (Conductor)", and how. */
    async saveTypes(
        input: Asker & { projectId: string; types: readonly ConductorTypeSettings[] },
    ): Promise<ConductorTypeSettings[]> {
        await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const project = await this.deps.projects.get(
            input.userId,
            input.workspaceId,
            input.projectId,
        );
        if (!(await this.deps.people.isOwnerOrAdmin(input.userId, input.workspaceId))) {
            throw new ConductorRefused('Only an Owner or an Admin changes ticket types.');
        }
        const types = z
            .array(ConductorTypeSettings)
            .max(20)
            .parse(input.types)
            .filter((one) =>
                project.ticketTypes.some((type) => type.toLowerCase() === one.type.toLowerCase()),
            );
        await this.deps.transaction.runLocked(`conductor-types:${input.projectId}`, (scope) =>
            scope.conductor.saveTypes(
                input.workspaceId,
                input.projectId,
                types,
                this.deps.clock.now(),
            ),
        );
        return types;
    }

    /** The type's Conductor settings when tickets of that type run "Dynamic (Conductor)". */
    async dynamicTypeOf(
        asker: Asker,
        projectId: string,
        type: string | null,
    ): Promise<ConductorTypeSettings | null> {
        return this.typeSettingsOf(asker, projectId, type);
    }

    async list(input: Asker): Promise<ConductorSessionList> {
        await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const sessions = await this.deps.transaction.runLocked(
            `conductor-list:${input.workspaceId}`,
            (scope) => scope.conductor.list(input.workspaceId, 50),
        );
        const summaries = await Promise.all(
            sessions.map(async (session) => {
                const ticket = await this.deps.tickets.get(session.workspaceId, session.ticketId);
                const state = session.state;
                const cost = state.plannerCostUsd + (ticket?.spentUsd ?? 0);
                return {
                    id: session.id,
                    title: session.title,
                    ticketKey: ticket?.key ?? '',
                    projectId: session.projectId,
                    status: state.status,
                    waitingOn: state.waitingOn,
                    line: lineOf(state, ticket),
                    costUsd: cost,
                    updatedAt: session.updatedAt.toISOString(),
                    createdAt: session.createdAt.toISOString(),
                };
            }),
        );
        summaries.sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting'));
        return {
            sessions: summaries,
            active: summaries.filter(({ status }) =>
                ['running', 'planning', 'replanning'].includes(status),
            ).length,
            waiting: summaries.filter(({ status }) => status === 'waiting').length,
        };
    }

    async get(input: Asker & { sessionId: string }): Promise<ConductorSessionView> {
        await memberOf(this.deps.people, input, () => new ConductorNotFound());
        return this.view(input, input.sessionId);
    }

    /** The session of a ticket, by its key (`WEB-12`), or `ConductorNotFound`. */
    async byTicketKey(input: Asker & { key: string }): Promise<ConductorSessionView> {
        await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const match = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/.exec(input.key.trim());
        if (match === null) throw new ConductorNotFound();
        const projects = await this.deps.projects.list(input.userId, input.workspaceId);
        const project = projects.find(
            (one) => one.key.toLowerCase() === (match[1] ?? '').toLowerCase(),
        );
        if (project === undefined) throw new ConductorNotFound();
        const ticket = await this.deps.tickets.getByNumber(
            input.workspaceId,
            project.id,
            Number(match[2]),
        );
        if (ticket === null) throw new ConductorNotFound();
        const session = await this.deps.transaction.runLocked(`ticket:${ticket.id}`, (scope) =>
            scope.conductor.getByTicket(ticket.id),
        );
        if (session === null) throw new ConductorNotFound();
        return this.view(input, session.id);
    }

    async answer(input: Asker & { sessionId: string; request: AnswerConductorInput }) {
        const member = await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const request = AnswerConductorInput.parse(input.request);
        return this.change(input, async (scope, session, ticket) => {
            const state = session.state;
            const question = state.questions.find(({ id }) => id === request.questionId);
            if (question === undefined) throw new ConductorRefused('There is no such question.');
            if (question.answer !== null)
                throw new ConductorRefused('That question was answered already.');
            const choice =
                request.choice === null ? null : (question.choices[request.choice] ?? null);
            if (!request.skip && choice === null && !request.text) {
                throw new ConductorRefused('Pick an answer or write one.');
            }
            const now = this.deps.clock.now();
            let next: ConductorState = {
                ...state,
                questions: state.questions.map((one) =>
                    one.id === question.id
                        ? {
                              ...one,
                              answer: {
                                  choice: request.skip ? null : request.choice,
                                  text: request.text || null,
                                  skipped: request.skip,
                                  by: member.name,
                                  at: now.toISOString(),
                              },
                          }
                        : one,
                ),
                status: 'planning',
                waitingOn: null,
            };
            const header = await this.headerOf(session, ticket, next);
            next = await this.queueTurn(scope, session, next, {
                kind: 'answer',
                ref: question.id,
                text: answerText(header, question.question, {
                    choice: choice?.label ?? null,
                    text: request.text,
                    skipped: request.skip,
                }),
            });
            return next;
        });
    }

    async steer(input: Asker & { sessionId: string; request: SteerConductorInput }) {
        const member = await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const request = SteerConductorInput.parse(input.request);
        return this.change(input, async (scope, session, ticket) => {
            const now = this.deps.clock.now();
            const steer = {
                id: this.deps.ids.next(),
                text: request.text,
                by: member.name,
                at: now.toISOString(),
                ack: null,
                rules: [],
            };
            let next: ConductorState = {
                ...session.state,
                steers: [...session.state.steers, steer].slice(-100),
            };
            next = withMoment(next, {
                id: this.deps.ids.next(),
                kind: 'steer',
                at: now,
                ref: steer.id,
                text: steer.text,
            });
            const header = await this.headerOf(session, ticket, next);
            return this.queueTurn(scope, session, next, {
                kind: 'steer',
                ref: steer.id,
                text: steerText(header, steer, next),
            });
        });
    }

    async editStep(input: Asker & { sessionId: string; request: EditConductorStepInput }) {
        const member = await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const request = EditConductorStepInput.parse(input.request);
        return this.change(input, async (scope, session, ticket) => {
            const state = session.state;
            const plan = currentPlanOf(state);
            if (plan === null) throw new ConductorRefused('There is no plan yet.');
            if (!plan.steps.some(({ id }) => id === request.step))
                throw new ConductorRefused('The plan has no such step.');
            const ran = ticket.run.runs.some(
                (run) => run.nodeId === request.step && !run.superseded,
            );
            if (ran && state.status === 'running') {
                throw new ConductorRefused('That step ran already: pause first, or steer.');
            }
            const now = this.deps.clock.now();
            const changed: ConductorPlan = {
                ...plan,
                steps: plan.steps.map((step) =>
                    step.id === request.step
                        ? {
                              ...step,
                              instruction: request.instruction,
                              original:
                                  step.original ??
                                  (step.instruction === request.instruction
                                      ? null
                                      : step.instruction),
                              editedBy: member.name,
                              editedAt: now.toISOString(),
                          }
                        : step,
                ),
            };
            const next = {
                ...state,
                plans: state.plans.map((one) => (one.version === plan.version ? changed : one)),
            };
            if (!ticket.isDraft && !ticket.finished)
                await this.swapGraph(scope, session, ticket, next, changed);
            return next;
        });
    }

    async act(input: Asker & { sessionId: string; request: ConductorActionInput }) {
        const member = await memberOf(this.deps.people, input, () => new ConductorNotFound());
        const request = ConductorActionInput.parse(input.request);
        return this.change(input, async (scope, session, ticket) => {
            const state = session.state;
            const now = this.deps.clock.now();
            const plan = currentPlanOf(state);
            switch (request.action) {
                case 'runPlan': {
                    if (plan === null) throw new ConductorRefused('There is no plan yet.');
                    if (state.status === 'running')
                        throw new ConductorRefused('The plan runs already.');
                    const moded =
                        request.mode === undefined ? state : { ...state, mode: request.mode };
                    return this.runPlan(scope, session, ticket, moded, plan, member.name, null);
                }
                case 'askChanges': {
                    if (plan === null) throw new ConductorRefused('There is no plan yet.');
                    const note = request.note || 'Make the plan better.';
                    const header = await this.headerOf(session, ticket, state);
                    let next = withMoment(
                        { ...state, status: 'planning', waitingOn: null },
                        { id: this.deps.ids.next(), kind: 'steer', at: now, ref: null, text: note },
                    );
                    next = await this.queueTurn(scope, session, next, {
                        kind: 'edit',
                        ref: null,
                        text: askChangesText(header, plan, note),
                    });
                    return next;
                }
                case 'approveReplan': {
                    const replan = state.replans.find(({ status }) => status === 'proposed');
                    if (replan === undefined)
                        throw new ConductorRefused('There is no replan to approve.');
                    return this.applyReplan(
                        scope,
                        session,
                        ticket,
                        state,
                        replan.id,
                        member.name,
                        'approved',
                    );
                }
                case 'rejectReplan': {
                    const replan = state.replans.find(({ status }) => status === 'proposed');
                    if (replan === undefined)
                        throw new ConductorRefused('There is no replan to reject.');
                    return {
                        ...state,
                        replans: state.replans.map((one) =>
                            one.id === replan.id
                                ? {
                                      ...one,
                                      status: 'rejected' as const,
                                      decidedAt: now.toISOString(),
                                      decidedBy: member.name,
                                  }
                                : one,
                        ),
                        status: 'paused',
                        waitingOn: null,
                    };
                }
                case 'pause': {
                    if (state.status !== 'running')
                        throw new ConductorRefused('Only a running plan pauses.');
                    if (!ticket.finished)
                        await advance(
                            scope,
                            ticket,
                            { type: 'stop', by: `${member.name} (Conductor pause)` },
                            this.deps,
                        );
                    return {
                        ...state,
                        status: 'paused',
                        waitingOn: null,
                        seenTicketVersion: ticket.version,
                    };
                }
                case 'resume': {
                    if (
                        state.status !== 'paused' &&
                        !(state.status === 'waiting' && state.waitingOn === 'planner')
                    ) {
                        throw new ConductorRefused('Only a paused session resumes.');
                    }
                    if (plan === null) throw new ConductorRefused('There is no plan yet.');
                    if (ticket.isDraft)
                        return this.runPlan(scope, session, ticket, state, plan, member.name, null);
                    const nodeId = ticket.run.currentNodeId ?? plan.steps[0]?.id ?? null;
                    if (nodeId === null) throw new ConductorRefused('Nothing to resume.');
                    const { ignored } = await advance(
                        scope,
                        ticket,
                        {
                            type: 'rerun',
                            nodeId,
                            by: member.name,
                            fresh: false,
                            note: request.note || null,
                            replan: true,
                        },
                        this.deps,
                    );
                    if (ignored) throw new ConductorRefused('The step cannot run again now.');
                    return {
                        ...state,
                        status: 'running',
                        waitingOn: null,
                        limitHit: null,
                        seenTicketVersion: ticket.version,
                    };
                }
                case 'stop': {
                    if (!ticket.finished && !ticket.isDraft) {
                        await advance(scope, ticket, { type: 'stop', by: member.name }, this.deps);
                    }
                    const stopped = await this.stopPlanner(scope, state);
                    return withMoment(
                        {
                            ...stopped,
                            status: 'stopped',
                            waitingOn: null,
                            finishedAt: now.toISOString(),
                            seenTicketVersion: ticket.version,
                        },
                        {
                            id: this.deps.ids.next(),
                            kind: 'note',
                            at: now,
                            text: `Stopped by ${member.name}.`,
                        },
                    );
                }
                case 'allowReplan': {
                    const next: ConductorState = {
                        ...state,
                        limits: { ...state.limits, maxReplans: state.limits.maxReplans + 1 },
                        limitHit: null,
                    };
                    if (
                        state.status === 'waiting' &&
                        state.waitingOn === 'limit' &&
                        state.limitHit === 'replans'
                    ) {
                        return this.askReplan(scope, session, ticket, {
                            ...next,
                            status: 'running',
                        });
                    }
                    return next;
                }
                case 'raiseLimit': {
                    const limits = { ...state.limits };
                    if (state.limitHit === 'budget')
                        limits.budgetUsd = Math.round(limits.budgetUsd * 150) / 100;
                    if (state.limitHit === 'time') limits.maxMinutes += 60;
                    if (state.limitHit === 'steps')
                        limits.maxSteps = Math.min(30, limits.maxSteps + 2);
                    let next: ConductorState = { ...state, limits, limitHit: null };
                    if (state.limitHit === 'budget' && !ticket.isDraft) {
                        ticket.raiseBudget(limits.budgetUsd - state.limits.budgetUsd, now);
                        await scope.tickets.save(ticket);
                        await advance(
                            scope,
                            ticket,
                            { type: 'budgetContinue', by: member.name, once: false },
                            this.deps,
                        );
                        next = { ...next, status: 'running', waitingOn: null };
                    } else if (
                        state.limitHit === 'time' &&
                        !ticket.isDraft &&
                        ticket.run.currentNodeId !== null
                    ) {
                        await advance(
                            scope,
                            ticket,
                            {
                                type: 'rerun',
                                nodeId: ticket.run.currentNodeId,
                                by: member.name,
                                fresh: false,
                                note: null,
                                replan: true,
                            },
                            this.deps,
                        );
                        next = { ...next, status: 'running', waitingOn: null };
                    } else if (state.limitHit === 'steps') {
                        next = {
                            ...next,
                            waitingOn: state.replans.some(({ status }) => status === 'proposed')
                                ? 'replan'
                                : 'plan',
                        };
                    }
                    return { ...next, seenTicketVersion: ticket.version };
                }
                case 'setMode': {
                    if (request.mode === undefined) throw new ConductorRefused('Name the mode.');
                    return { ...state, mode: request.mode };
                }
                case 'usePipeline': {
                    const existing = plan?.existingPipeline ?? null;
                    if (plan === null || existing === null) {
                        throw new ConductorRefused('The plan names no existing pipeline.');
                    }
                    if (!ticket.isDraft && !ticket.finished) {
                        throw new ConductorRefused('The ticket runs already.');
                    }
                    return this.usePipeline(scope, session, ticket, state, existing, member.name);
                }
                case 'revertStep': {
                    if (plan === null || request.step === undefined)
                        throw new ConductorRefused('Name the step.');
                    const changed: ConductorPlan = {
                        ...plan,
                        steps: plan.steps.map((step) =>
                            step.id === request.step && step.original !== null
                                ? {
                                      ...step,
                                      instruction: step.original,
                                      original: null,
                                      editedBy: null,
                                      editedAt: null,
                                  }
                                : step,
                        ),
                    };
                    return {
                        ...state,
                        plans: state.plans.map((one) =>
                            one.version === plan.version ? changed : one,
                        ),
                    };
                }
            }
        });
    }

    /** A draft agent saved to the Library: the plan's steps keep running the draft's copy. */
    async markDraftSaved(input: Asker & { sessionId: string; name: string; agentId: string }) {
        return this.change(input, async (_scope, session) => ({
            ...session.state,
            drafts: session.state.drafts.map((draft) =>
                draft.name === input.name ? { ...draft, savedAgentId: input.agentId } : draft,
            ),
        }));
    }

    async markPipelineSaved(
        input: Asker & {
            sessionId: string;
            pipeline: { id: string; name: string; skipped: string[] };
        },
    ) {
        return this.change(input, async (_scope, session) => ({
            ...session.state,
            savedPipeline: input.pipeline,
        }));
    }

    /** What Save as pipeline and Save to library read: the session as stored. */
    async stored(input: Asker & { sessionId: string }): Promise<ConductorSession> {
        await memberOf(this.deps.people, input, () => new ConductorNotFound());
        if (!Id.safeParse(input.sessionId).success) throw new ConductorNotFound();
        const session = await this.deps.transaction.runLocked(
            `conductor:${input.sessionId}`,
            (scope) => scope.conductor.get(input.sessionId),
        );
        if (session === null || session.workspaceId !== input.workspaceId)
            throw new ConductorNotFound();
        return session;
    }

    // ---------------------------------------------------------------- the Planner's tools

    async tool(
        caller: { worker: CallingWorker; jobId: string },
        name: string,
        args: unknown,
    ): Promise<ConductorToolAnswer> {
        const tool = ConductorTool.safeParse(name);
        if (!tool.success) return { text: `There is no tool ${name}.`, isError: true };
        const job = await jobOfWorker(this.deps.jobs, caller.worker, caller.jobId);
        const conductor = job.payload.chat?.conductor ?? null;
        if (job.payload.kind !== JobKind.enum.chat || conductor === null) throw new JobNotFound();
        if (job.over) throw new JobOver();
        const found = await this.deps.transaction.runLocked(
            `conductor:${conductor.sessionId}`,
            (scope) => scope.conductor.get(conductor.sessionId),
        );
        if (found === null || found.workspaceId !== job.workspaceId) throw new JobNotFound();
        const asker = { userId: found.userId, workspaceId: found.workspaceId };
        const known =
            tool.data === 'propose_plan' || tool.data === 'propose_replan'
                ? await this.knownAgents(asker)
                : [];
        try {
            return await this.deps.transaction.runLocked(
                `ticket:${found.ticketId}`,
                async (scope) => {
                    const session = await scope.conductor.get(found.id);
                    const ticket = await scope.tickets.get(found.workspaceId, found.ticketId);
                    if (session === null || ticket === null) throw new JobNotFound();
                    const answer = await this.runTool(
                        scope,
                        session,
                        ticket,
                        tool.data,
                        args,
                        known,
                    );
                    if (answer.state !== null) {
                        session.update(answer.state, this.deps.clock.now());
                        await scope.conductor.save(session);
                    }
                    return { text: answer.text, isError: answer.isError };
                },
            );
        } catch (error) {
            if (error instanceof ConductorRefused) return { text: error.message, isError: true };
            throw error;
        }
    }

    private async runTool(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        tool: ConductorTool,
        args: unknown,
        known: readonly KnownAgent[],
    ): Promise<{ text: string; isError: boolean; state: ConductorState | null }> {
        const state = session.state;
        const now = this.deps.clock.now();
        const refuse = (text: string) => ({ text, isError: true, state: null });
        const parse = <T extends z.ZodType>(schema: T): z.infer<T> | string => {
            const parsed = schema.safeParse(args);
            return parsed.success
                ? parsed.data
                : `Invalid input: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`;
        };
        switch (tool) {
            case 'get_session': {
                const plan = currentPlanOf(state);
                return {
                    text: JSON.stringify(
                        {
                            goal: state.goal,
                            mode: state.mode,
                            limits: state.limits,
                            status: state.status,
                            ticket: {
                                key: ticket.key,
                                status: ticket.run.status,
                                currentStep: ticket.run.currentNodeId,
                                spentUsd: ticket.spentUsd,
                            },
                            understanding: state.understanding,
                            questions: state.questions.map(({ question, answer }) => ({
                                question,
                                answer,
                            })),
                            plan,
                            replansUsed: replansUsed(state),
                            steers: state.steers.map(({ id, text, ack }) => ({ id, text, ack })),
                            drafts: state.drafts.map(({ name, instructions }) => ({
                                name,
                                instructions,
                            })),
                        },
                        null,
                        1,
                    ),
                    isError: false,
                    state: null,
                };
            }
            case 'report_understanding': {
                const input = parse(ReportUnderstandingInput);
                if (typeof input === 'string') return refuse(input);
                const next = withMoment(
                    { ...state, understanding: { ...input, at: now.toISOString() } },
                    { id: this.deps.ids.next(), kind: 'understood', at: now },
                );
                return {
                    text: 'Recorded. Ask one question (ask_question) or propose the plan.',
                    isError: false,
                    state: next,
                };
            }
            case 'ask_question': {
                const input = parse(AskQuestionInput);
                if (typeof input === 'string') return refuse(input);
                if (state.questions.some(({ answer }) => answer === null)) {
                    return refuse('A question waits for the person already: end your turn.');
                }
                if (state.questions.length >= 20)
                    return refuse('Too many questions: decide yourself.');
                const id = this.deps.ids.next();
                let next: ConductorState = {
                    ...state,
                    questions: [
                        ...state.questions,
                        { id, ...input, askedAt: now.toISOString(), answer: null },
                    ],
                    status: state.status === 'replanning' ? 'replanning' : 'waiting',
                    waitingOn: 'question',
                };
                next = withMoment(next, {
                    id: this.deps.ids.next(),
                    kind: 'question',
                    at: now,
                    ref: id,
                    text: input.question,
                });
                return {
                    text: 'Asked. End your turn now: the answer comes in your next turn.',
                    isError: false,
                    state: next,
                };
            }
            case 'create_draft_agent': {
                const input = parse(ConductorDraftAgent);
                if (typeof input === 'string') return refuse(input);
                if (!state.allowDraftAgents)
                    return refuse(
                        'Draft agents are not allowed for this session: use an existing agent.',
                    );
                const others = state.drafts.filter(({ name }) => name !== input.name);
                if (others.length >= 10) return refuse('Too many draft agents.');
                const before = state.drafts.find(({ name }) => name === input.name);
                const draft = {
                    ...input,
                    id: before?.id ?? this.deps.ids.next(),
                    createdAt: now.toISOString(),
                    savedAgentId: null,
                };
                return {
                    text: `Draft agent ${input.name} recorded for this ticket only. Use it in a step as {"draft": "${input.name}"}.`,
                    isError: false,
                    state: { ...state, drafts: [...others, draft] },
                };
            }
            case 'propose_plan': {
                const input = parse(ProposePlanInput);
                if (typeof input === 'string') return refuse(input);
                if (state.status === 'running' || state.status === 'replanning') {
                    return refuse('The plan runs already: use propose_replan.');
                }
                if (input.steps.length > state.limits.maxSteps) {
                    return refuse(
                        `The plan has ${input.steps.length} steps; this session allows at most ${state.limits.maxSteps}. Merge steps.`,
                    );
                }
                const made = stepsOf(input.steps, known, state.drafts, currentPlanOf(state));
                if ('error' in made) return refuse(made.error);
                const version = (state.plans.at(-1)?.version ?? 0) + 1;
                const plan: ConductorPlan = {
                    version,
                    summary: input.summary,
                    steps: made.steps,
                    createdAt: now.toISOString(),
                    approvedAt: null,
                    approvedBy: null,
                    existingPipeline: await this.existingOf(session, input.existingPipeline),
                    fromPipeline: false,
                };
                const problem = await this.problemsOf(session, plan, state);
                if (problem !== null) return refuse(problem);
                let next: ConductorState = {
                    ...state,
                    plans: [...state.plans, plan].slice(-13),
                    currentPlan: version,
                    status: 'waiting',
                    waitingOn: 'plan',
                };
                next = withMoment(next, {
                    id: this.deps.ids.next(),
                    kind: 'plan',
                    at: now,
                    ref: String(version),
                    text: planLine(plan),
                });
                const runsAtOnce =
                    state.mode === 'auto' ||
                    (state.mode === 'autoConfirmAgents' && !planUsesDrafts(plan));
                if (runsAtOnce) {
                    next = await this.runPlan(
                        scope,
                        session,
                        ticket,
                        next,
                        plan,
                        'Conductor (Auto)',
                        null,
                    );
                    return {
                        text: `Plan v${version} recorded and running (${state.mode}).`,
                        isError: false,
                        state: next,
                    };
                }
                if (state.mode === 'autoConfirmAgents')
                    next = { ...next, waitingOn: 'draftAgents' };
                return {
                    text: `Plan v${version} recorded; it waits for the person's approval. End your turn.`,
                    isError: false,
                    state: next,
                };
            }
            case 'propose_replan': {
                const input = parse(ProposeReplanInput);
                if (typeof input === 'string') return refuse(input);
                const current = currentPlanOf(state);
                if (current === null) return refuse('There is no plan yet: use propose_plan.');
                if (state.replans.some(({ status }) => status === 'proposed')) {
                    return refuse('A replan waits for the person already.');
                }
                if (replansUsed(state) >= state.limits.maxReplans) {
                    const next = withMoment(
                        { ...state, status: 'waiting', waitingOn: 'limit', limitHit: 'replans' },
                        { id: this.deps.ids.next(), kind: 'limit', at: now, text: 'replans' },
                    );
                    return {
                        text: `No replans left (${state.limits.maxReplans} used). The session waits for the person.`,
                        isError: true,
                        state: next,
                    };
                }
                const made = stepsOf(input.steps, known, state.drafts, current);
                if ('error' in made) return refuse(made.error);
                const version = (state.plans.at(-1)?.version ?? 0) + 1;
                const plan: ConductorPlan = {
                    version,
                    summary: input.summary || current.summary,
                    steps: made.steps,
                    createdAt: now.toISOString(),
                    approvedAt: null,
                    approvedBy: null,
                    existingPipeline: null,
                    fromPipeline: false,
                };
                const problem = await this.problemsOf(session, plan, state);
                if (problem !== null) return refuse(problem);
                const changes = planChanges(current, plan);
                const fromStep =
                    input.fromStep !== undefined &&
                    plan.steps.some(({ id }) => id === input.fromStep)
                        ? input.fromStep
                        : (plan.steps.find((step) =>
                              changes.some(
                                  (change) => change.step === step.id && change.type !== 'remove',
                              ),
                          )?.id ??
                          ticket.run.currentNodeId ??
                          plan.steps[0]?.id ??
                          'start');
                const replan = {
                    id: this.deps.ids.next(),
                    number: replansUsed(state) + 1,
                    title: input.title,
                    reason: input.reason,
                    evidence: input.evidence,
                    fromStep,
                    changes,
                    plan,
                    status: 'proposed' as const,
                    createdAt: now.toISOString(),
                    decidedAt: null,
                    decidedBy: null,
                };
                let next: ConductorState = {
                    ...state,
                    replans: [...state.replans, replan],
                    status: 'waiting',
                    waitingOn: 'replan',
                };
                next = withMoment(next, {
                    id: this.deps.ids.next(),
                    kind: 'replan',
                    at: now,
                    ref: replan.id,
                    text: input.title,
                });
                if (plan.steps.length > state.limits.maxSteps) {
                    next = { ...next, waitingOn: 'limit', limitHit: 'steps' };
                    return {
                        text: `Replan recorded, but it has ${plan.steps.length} steps (max ${state.limits.maxSteps}): it waits for the person.`,
                        isError: false,
                        state: next,
                    };
                }
                const newDrafts = plan.steps.some(
                    (step) =>
                        step.agent !== null &&
                        'draft' in step.agent &&
                        !current.steps.some(
                            (one) => JSON.stringify(one.agent) === JSON.stringify(step.agent),
                        ),
                );
                const auto =
                    state.mode === 'auto' || (state.mode === 'autoConfirmAgents' && !newDrafts);
                if (auto && (ticket.finished || ticket.run.status === 'stuck')) {
                    next = await this.applyReplan(
                        scope,
                        session,
                        ticket,
                        next,
                        replan.id,
                        'Conductor (Auto)',
                        'autoApplied',
                    );
                    return {
                        text: `Replan ${replan.number} applied (${state.mode}); the run goes on from ${fromStep}.`,
                        isError: false,
                        state: next,
                    };
                }
                return {
                    text: `Replan ${replan.number} recorded; it waits for the person. End your turn.`,
                    isError: false,
                    state: next,
                };
            }
            case 'acknowledge_steer': {
                const input = parse(AcknowledgeSteerInput);
                if (typeof input === 'string') return refuse(input);
                const steer = state.steers.find(({ id }) => id === input.steerId);
                if (steer === undefined) return refuse('There is no such steer.');
                const plan = currentPlanOf(state);
                const done = new Set(
                    ticket.run.runs
                        .filter(
                            (run) =>
                                (run.status === 'passed' || run.status === 'failed') &&
                                !run.superseded,
                        )
                        .map(({ nodeId }) => nodeId),
                );
                const rules = input.rules.filter(
                    (rule) =>
                        plan?.steps.some(({ id }) => id === rule.step) && !done.has(rule.step),
                );
                let next: ConductorState = {
                    ...state,
                    steers: state.steers.map((one) =>
                        one.id === steer.id
                            ? {
                                  ...one,
                                  ack: input.ack,
                                  rules: rules.map((rule) => ({
                                      ...rule,
                                      title:
                                          plan?.steps.find(({ id }) => id === rule.step)?.title ??
                                          rule.step,
                                  })),
                              }
                            : one,
                    ),
                };
                if (plan !== null && rules.length > 0) {
                    const changed: ConductorPlan = {
                        ...plan,
                        steps: plan.steps.map((step) => ({
                            ...step,
                            rules: [
                                ...step.rules,
                                ...rules
                                    .filter((rule) => rule.step === step.id)
                                    .map(({ text }) => text),
                            ].slice(-20),
                        })),
                    };
                    next = {
                        ...next,
                        plans: next.plans.map((one) =>
                            one.version === plan.version ? changed : one,
                        ),
                    };
                    if (!ticket.isDraft && !ticket.finished)
                        await this.swapGraph(scope, session, ticket, next, changed);
                }
                const skipped = input.rules.length - rules.length;
                return {
                    text: `Acknowledged${rules.length > 0 ? `; ${rules.length} rule(s) added` : ''}${skipped > 0 ? `; ${skipped} left out (unknown or finished steps)` : ''}.`,
                    isError: false,
                    state: next,
                };
            }
            case 'report_done': {
                const input = parse(ReportDoneInput);
                if (typeof input === 'string') return refuse(input);
                return {
                    text: 'Recorded.',
                    isError: false,
                    state: { ...state, doneSummary: input.summary },
                };
            }
        }
    }

    // ---------------------------------------------------------------- the scheduler

    /** Every two seconds: Planner turns that ended, tickets that moved, limits. */
    async tick(): Promise<void> {
        const sessions = await this.deps.transaction.runLocked('conductor-tick', (scope) =>
            scope.conductor.listActive(),
        );
        for (const found of sessions) {
            await this.deps.transaction.runLocked(`ticket:${found.ticketId}`, async (scope) => {
                const session = await scope.conductor.get(found.id);
                const ticket = await scope.tickets.get(found.workspaceId, found.ticketId);
                if (session === null || ticket === null) return;
                const before = session.state;
                const next = await this.look(scope, session, ticket, before);
                if (next !== before) {
                    session.update(next, this.deps.clock.now());
                    await scope.conductor.save(session);
                }
            });
        }
    }

    private async look(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
    ): Promise<ConductorState> {
        const now = this.deps.clock.now();
        let next = state;
        // The Planner's turn ended.
        if (next.plannerMessageId !== null) {
            const message = await scope.chats.getMessage(next.plannerMessageId);
            if (message === null || message.over) {
                const turn = next.plannerTurn;
                next = {
                    ...next,
                    plannerMessageId: null,
                    plannerTurn: null,
                    plannerCostUsd: next.plannerCostUsd + (message?.costUsd ?? 0),
                    plannerError: message?.error ?? null,
                    plannerNote: message?.text ? message.text.slice(0, 4_000) : next.plannerNote,
                };
                const stillPlanning =
                    next.status === 'planning' ||
                    (next.status === 'replanning' && turn === 'replan');
                if (stillPlanning && next.pending.length === 0) {
                    next = { ...next, status: 'waiting', waitingOn: 'planner' };
                }
                if (
                    next.status === 'replanning' &&
                    next.pending.length === 0 &&
                    turn !== 'replan'
                ) {
                    next = { ...next, status: 'running' };
                }
                const [first, ...rest] = next.pending;
                if (first !== undefined) {
                    next = await this.dispatch(scope, session, { ...next, pending: rest }, first);
                }
            }
        }
        if (ticket.isDraft) return next;
        if (next.status !== 'running' && next.status !== 'replanning') return next;
        if (ticket.version === next.seenTicketVersion)
            return this.timeLimit(scope, session, ticket, next, now);
        next = { ...next, seenTicketVersion: ticket.version };
        const status = ticket.run.status;
        if (status === 'done') {
            const plan = currentPlanOf(next);
            const total = next.plannerCostUsd + ticket.spentUsd;
            const minutes =
                next.runStartedAt === null
                    ? 0
                    : Math.round((now.getTime() - Date.parse(next.runStartedAt)) / 60_000);
            const summary =
                next.doneSummary ??
                `${plan === null ? '' : `${plan.steps.length} steps`} in ${minutes} min for $${total.toFixed(2)}; ${ticket.run.pullRequests.length} pull request(s).`;
            const header = await this.headerOf(session, ticket, next);
            next = await this.queueTurn(scope, session, next, {
                kind: 'followUp',
                ref: null,
                text: doneText(header, ticket.run.pullRequests.length, next),
            });
            return withMoment(
                {
                    ...next,
                    status: 'done',
                    waitingOn: null,
                    finishedAt: now.toISOString(),
                    doneSummary: summary,
                    pipelineSuggestion:
                        plan === null ? null : await this.suggestionOf(session, ticket, plan),
                },
                { id: this.deps.ids.next(), kind: 'done', at: now, text: summary },
            );
        }
        if (next.status === 'replanning') return next;
        const reason = ticket.run.reason;
        if (status === 'stopped' && reason?.code === 'stoppedByPerson') {
            return withMoment(
                { ...next, status: 'stopped', waitingOn: null, finishedAt: now.toISOString() },
                {
                    id: this.deps.ids.next(),
                    kind: 'note',
                    at: now,
                    text: `Stopped from the ticket by ${reason.by ?? 'a person'}.`,
                },
            );
        }
        if ((status === 'stuck' || status === 'stopped') && reason !== null) {
            if (reason.code === 'ticketBudget') {
                return withMoment(
                    { ...next, status: 'waiting', waitingOn: 'limit', limitHit: 'budget' },
                    { id: this.deps.ids.next(), kind: 'limit', at: now, text: 'budget' },
                );
            }
            if (FAILED_STOP.has(reason.code)) return this.askReplan(scope, session, ticket, next);
        }
        return this.timeLimit(scope, session, ticket, next, now);
    }

    private async timeLimit(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
        now: Date,
    ): Promise<ConductorState> {
        if (state.status !== 'running' || state.runStartedAt === null) return state;
        const minutes = (now.getTime() - Date.parse(state.runStartedAt)) / 60_000;
        if (minutes < state.limits.maxMinutes) return state;
        if (!ticket.finished)
            await advance(scope, ticket, { type: 'stop', by: 'Conductor (time limit)' }, this.deps);
        void session;
        return withMoment(
            {
                ...state,
                status: 'waiting',
                waitingOn: 'limit',
                limitHit: 'time',
                seenTicketVersion: ticket.version,
            },
            { id: this.deps.ids.next(), kind: 'limit', at: now, text: 'time' },
        );
    }

    /** A step failed: the Planner is asked for a replan, unless no replans are left. */
    private async askReplan(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
    ): Promise<ConductorState> {
        const now = this.deps.clock.now();
        const plan = currentPlanOf(state);
        if (plan === null) return state;
        if (replansUsed(state) >= state.limits.maxReplans) {
            return withMoment(
                { ...state, status: 'waiting', waitingOn: 'limit', limitHit: 'replans' },
                { id: this.deps.ids.next(), kind: 'limit', at: now, text: 'replans' },
            );
        }
        const total = state.plannerCostUsd + ticket.spentUsd;
        if (total >= state.limits.budgetUsd) {
            return withMoment(
                { ...state, status: 'waiting', waitingOn: 'limit', limitHit: 'budget' },
                { id: this.deps.ids.next(), kind: 'limit', at: now, text: 'budget' },
            );
        }
        const reason = ticket.run.reason;
        const nodeId = reason?.nodeId ?? ticket.run.currentNodeId ?? '';
        const last = [...ticket.run.runs].reverse().find((run) => run.nodeId === nodeId);
        const failures = last?.data?.[TESTS_FAILURES_FIELD];
        const header = await this.headerOf(session, ticket, state);
        const text = replanText(header, {
            stepTitle: last?.title ?? reason?.nodeTitle ?? nodeId,
            stepId: nodeId,
            reason,
            error: last?.error ?? reason?.message ?? null,
            failures: typeof failures === 'string' ? failures : null,
            plan,
            used: replansUsed(state),
            max: state.limits.maxReplans,
        });
        return this.queueTurn(
            scope,
            session,
            { ...state, status: 'replanning', waitingOn: null },
            { kind: 'replan', text, ref: nodeId },
        );
    }

    // ---------------------------------------------------------------- running plans

    /** Checks a plan's map against the library (with the session's drafts). */
    private async problemsOf(
        session: ConductorSession,
        plan: ConductorPlan,
        state: ConductorState,
    ): Promise<string | null> {
        const contents = await this.deps.library.contentsOf(session.userId, session.workspaceId);
        const graph = planToGraph(plan, state.drafts);
        const library = this.libraryFor(graph, contents, state);
        const problems = pipelineProblems(graph, catalogOfLibrary(library)).filter(
            ({ code }) => code !== 'unknownAgentRepository',
        );
        if (problems.length === 0) return null;
        return `The plan's map has problems: ${problems
            .slice(0, 5)
            .map(
                (one) =>
                    `${one.code}${one.nodeId ? ` at ${one.nodeId}` : ''}${one.ref ? ` (${one.ref})` : ''}`,
            )
            .join('; ')}. Fix the steps and call again.`;
    }

    /** The library copy a plan runs with: what its map uses, plus the session's draft agents. */
    private libraryFor(
        graph: ReturnType<typeof planToGraph>,
        contents: TicketLibrary,
        state: ConductorState,
    ): TicketLibrary {
        const used = libraryUsedBy(graph, contents);
        const now = this.deps.clock.now().toISOString();
        const drafts: Agent[] = state.drafts.map((draft) => {
            const base =
                draft.basedOn === null
                    ? null
                    : (contents.agents.find(({ id }) => id === draft.basedOn) ?? null);
            const defaults = agentDefaults();
            const skills = draft.skills.flatMap((name) => {
                const skill = contents.skills.find((one) => one.name === name);
                return skill === undefined ? [] : [{ kind: 'landed' as const, skillId: skill.id }];
            });
            const mcpServers = draft.mcp.flatMap((name) => {
                const server = contents.mcpServers.find((one) => one.name === name);
                return server === undefined
                    ? []
                    : [{ serverId: server.id, mode: 'all' as const, tools: [] }];
            });
            return {
                ...defaults,
                ...(base === null ? {} : base),
                id: draft.id,
                name: draft.name,
                description:
                    draft.description ||
                    `Draft agent of a Conductor session: ${draft.why}`.slice(0, 300),
                model: draft.model,
                instructions: draft.instructions,
                filesAccess: draft.edits ? 'edit' : 'read',
                skills,
                mcpServers,
                template: null,
                version: 1,
                createdAt: now,
                updatedAt: now,
                commandsAllowedBy: null,
                commandsAllowedAt: null,
            };
        });
        const draftSkillIds = new Set(
            drafts.flatMap(({ skills }) =>
                skills.flatMap((ref) => (ref.kind === 'landed' ? [ref.skillId] : [])),
            ),
        );
        const draftServerIds = new Set(
            drafts.flatMap(({ mcpServers }) => mcpServers.map(({ serverId }) => serverId)),
        );
        return {
            ...used,
            draftAgentIds: drafts.map(({ id }) => id),
            agents: [
                ...used.agents.filter(({ id }) => !drafts.some((one) => one.id === id)),
                ...drafts,
            ],
            skills: [
                ...used.skills,
                ...contents.skills.filter(
                    ({ id }) => draftSkillIds.has(id) && !used.skills.some((one) => one.id === id),
                ),
            ],
            mcpServers: [
                ...used.mcpServers,
                ...contents.mcpServers.filter(
                    ({ id }) =>
                        draftServerIds.has(id) && !used.mcpServers.some((one) => one.id === id),
                ),
            ],
        };
    }

    /** The approved plan becomes the ticket's pipeline copy, run by the run engine. */
    private async runPlan(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
        plan: ConductorPlan,
        by: string,
        fromStep: string | null,
    ): Promise<ConductorState> {
        const now = this.deps.clock.now();
        const contents = await this.deps.library.contentsOf(session.userId, session.workspaceId);
        const graph = planToGraph(plan, state.drafts);
        const library = this.libraryFor(graph, contents, state);
        const budgetUsd = Math.max(
            0.01,
            Math.round((state.limits.budgetUsd - state.plannerCostUsd) * 100) / 100,
        );
        const approved: ConductorPlan = { ...plan, approvedAt: now.toISOString(), approvedBy: by };
        if (ticket.isDraft || ticket.finished) {
            const project = await this.deps.projects.get(
                session.userId,
                session.workspaceId,
                session.projectId,
            );
            const repositories = await catalogOf(this.deps.repositories, session.workspaceId);
            const begun = ticket.isDraft || ticket.run.runs.length === 0;
            if (begun || fromStep === null) {
                ticket.begin(
                    {
                        repositories,
                        defaultRepos: ticketReposOf(null, project, repositories),
                        pipelineId: null,
                        pipelineName: `Conductor plan v${plan.version}`,
                        pipelineVersion: plan.version,
                        graph,
                        library,
                        budgetUsd,
                    },
                    now,
                    by,
                );
                await scope.tickets.save(ticket);
                await advance(scope, ticket, { type: 'start' }, this.deps);
            } else {
                ticket.replacePlan(
                    { graph, library, name: `Conductor plan v${plan.version}`, budgetUsd },
                    now,
                );
                await scope.tickets.save(ticket);
                const { ignored } = await advance(
                    scope,
                    ticket,
                    {
                        type: 'rerun',
                        nodeId: fromStep,
                        by,
                        fresh: true,
                        note: `Conductor plan v${plan.version}`,
                        replan: true,
                    },
                    this.deps,
                );
                if (ignored) throw new ConductorRefused(`The run cannot go on from ${fromStep}.`);
            }
        } else {
            ticket.replacePlan(
                { graph, library, name: `Conductor plan v${plan.version}`, budgetUsd },
                now,
            );
            await scope.tickets.save(ticket);
            const nodeId = fromStep ?? ticket.run.currentNodeId;
            if (nodeId !== null) {
                const { ignored } = await advance(
                    scope,
                    ticket,
                    {
                        type: 'rerun',
                        nodeId,
                        by,
                        fresh: true,
                        note: `Conductor plan v${plan.version}`,
                        replan: true,
                    },
                    this.deps,
                );
                if (ignored) throw new ConductorRefused(`The run cannot go on from ${nodeId}.`);
            }
        }
        let next: ConductorState = {
            ...state,
            plans: state.plans.map((one) => (one.version === plan.version ? approved : one)),
            currentPlan: plan.version,
            status: 'running',
            waitingOn: null,
            limitHit: null,
            runStartedAt: state.runStartedAt ?? now.toISOString(),
            seenTicketVersion: ticket.version,
        };
        if (fromStep === null) {
            next = withMoment(next, {
                id: this.deps.ids.next(),
                kind: 'run',
                at: now,
                ref: String(plan.version),
                text: `Plan v${plan.version} approved by ${by}`,
            });
        }
        return next;
    }

    private async applyReplan(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
        replanId: string,
        by: string,
        status: 'approved' | 'autoApplied',
    ): Promise<ConductorState> {
        const replan = state.replans.find(({ id }) => id === replanId);
        if (replan === undefined) throw new ConductorRefused('There is no such replan.');
        const now = this.deps.clock.now();
        const withPlan: ConductorState = {
            ...state,
            plans: [
                ...state.plans.filter(({ version }) => version !== replan.plan.version),
                replan.plan,
            ].slice(-13),
            replans: state.replans.map((one) =>
                one.id === replanId
                    ? { ...one, status, decidedAt: now.toISOString(), decidedBy: by }
                    : one,
            ),
        };
        return this.runPlan(scope, session, ticket, withPlan, replan.plan, by, replan.fromStep);
    }

    /** A plan's map changed while it runs (an edit, a steer's rules): later steps read it. */
    private async swapGraph(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
        plan: ConductorPlan,
    ): Promise<void> {
        const contents = await this.deps.library.contentsOf(session.userId, session.workspaceId);
        const graph = planToGraph(plan, state.drafts);
        ticket.replacePlan(
            {
                graph,
                library: this.libraryFor(graph, contents, state),
                name: `Conductor plan v${plan.version}`,
                budgetUsd: ticket.budgetUsd,
            },
            this.deps.clock.now(),
        );
        await scope.tickets.save(ticket);
    }

    /** The project's pipeline the Planner named as fitting too; null when it has no such one. */
    private async existingOf(
        session: ConductorSession,
        named: { id: string; why: string } | null,
    ): Promise<ConductorPlan['existingPipeline']> {
        if (named === null) return null;
        const list = await this.deps.pipelines.list(
            session.userId,
            session.workspaceId,
            session.projectId,
        );
        const found = list.pipelines.find(({ id }) => id === named.id);
        if (found === undefined || found.graph === null) {
            throw new ConductorRefused(
                `The project has no saved pipeline ${named.id}: name one list_pipelines shows, or leave existingPipeline out.`,
            );
        }
        return { id: found.id, name: found.name, why: named.why };
    }

    /**
     * "Use pipeline <name>": the ticket runs the existing pipeline as is. The session keeps a
     * plan version that mirrors its blocks, so the flow shows its steps; replans work as usual.
     */
    private async usePipeline(
        scope: RunScope,
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
        existing: NonNullable<ConductorPlan['existingPipeline']>,
        by: string,
    ): Promise<ConductorState> {
        const now = this.deps.clock.now();
        const project = await this.deps.projects.get(
            session.userId,
            session.workspaceId,
            session.projectId,
        );
        const snapshot = await snapshotFor(
            {
                pipelines: this.deps.pipelines,
                library: this.deps.library,
                repositories: this.deps.repositories,
            },
            project,
            { userId: session.userId, workspaceId: session.workspaceId },
            existing.id,
        );
        const steps: ConductorPlan['steps'] = snapshot.graph.nodes.flatMap(
            (node): ConductorPlan['steps'] => {
                if (node.kind !== 'agent' && node.kind !== 'push') return [];
                const agent =
                    node.kind === 'push'
                        ? null
                        : node.agentId !== null
                          ? { landedId: node.agentId }
                          : node.repoAgent !== null
                            ? { repo: node.repoAgent }
                            : node.machineAgent !== null
                              ? { machine: node.machineAgent }
                              : null;
                const landed =
                    node.kind === 'agent' && node.agentId !== null
                        ? snapshot.library.agents.find(({ id }) => id === node.agentId)
                        : undefined;
                return [
                    {
                        id: node.id,
                        title: node.title,
                        kind:
                            node.kind === 'push'
                                ? 'push'
                                : node.tests?.run
                                  ? 'runTests'
                                  : node.tests?.writes
                                    ? 'writeTests'
                                    : 'agent',
                        agent,
                        flow: null,
                        instruction:
                            node.kind === 'agent'
                                ? node.instructions.slice(0, 4_000) || node.title
                                : 'Push and open the pull request.',
                        why: `Step of the pipeline ${existing.name}.`,
                        skills: [],
                        mcp: [],
                        repos: null,
                        tests: null,
                        memoryIds: node.kind === 'agent' ? node.memories.slice(0, 10) : [],
                        split: node.kind === 'agent' && node.maySplit,
                        outputs: [],
                        next: [],
                        loop: null,
                        estimateMinutes: null,
                        estimateUsd: null,
                        agentName:
                            node.kind === 'push'
                                ? 'Push & PR'
                                : (landed?.name ??
                                  node.repoAgent?.name ??
                                  node.machineAgent?.name ??
                                  node.title),
                        place:
                            node.kind === 'push'
                                ? 'builtin'
                                : node.repoAgent !== null
                                  ? 'repo'
                                  : node.machineAgent !== null
                                    ? 'machine'
                                    : 'landed',
                        rules: [],
                        original: null,
                        editedBy: null,
                        editedAt: null,
                    },
                ];
            },
        );
        if (steps.length === 0) throw new ConductorRefused('That pipeline has no steps.');
        const version = (state.plans.at(-1)?.version ?? 0) + 1;
        const plan: ConductorPlan = {
            version,
            summary: `Runs the pipeline ${existing.name} as it is.`,
            steps,
            createdAt: now.toISOString(),
            approvedAt: now.toISOString(),
            approvedBy: by,
            existingPipeline: existing,
            fromPipeline: true,
        };
        ticket.begin(
            {
                ...snapshot,
                budgetUsd: Math.max(0.01, state.limits.budgetUsd - state.plannerCostUsd),
            },
            now,
            by,
        );
        await scope.tickets.save(ticket);
        await advance(scope, ticket, { type: 'start' }, this.deps);
        return withMoment(
            {
                ...state,
                plans: [...state.plans, plan].slice(-13),
                currentPlan: version,
                status: 'running',
                waitingOn: null,
                runStartedAt: state.runStartedAt ?? now.toISOString(),
                seenTicketVersion: ticket.version,
            },
            {
                id: this.deps.ids.next(),
                kind: 'run',
                at: now,
                ref: String(version),
                text: `Pipeline ${existing.name} started by ${by}`,
            },
        );
    }

    /**
     * Done: whether to suggest saving the plan as a pipeline. Not when it ran an existing
     * pipeline or one of the project's pipelines runs the same steps (`matches` then names it
     * and nothing is suggested); `timesRun` counts earlier done sessions of the project that
     * ran the same step and agent sequence.
     */
    private async suggestionOf(
        session: ConductorSession,
        ticket: Ticket,
        plan: ConductorPlan,
    ): Promise<ConductorState['pipelineSuggestion']> {
        if (plan.fromPipeline) return null;
        const signature = planSignature(plan.steps);
        const list = await this.deps.pipelines.list(
            session.userId,
            session.workspaceId,
            session.projectId,
        );
        const match = list.pipelines.find(
            (pipeline) => pipeline.graph !== null && graphSignature(pipeline.graph) === signature,
        );
        if (match !== undefined) return null;
        const earlier = await this.deps.transaction.runLocked(
            `conductor-list:${session.workspaceId}`,
            (scope) => scope.conductor.list(session.workspaceId, 200),
        );
        const same = earlier.filter((one) => {
            if (
                one.id === session.id ||
                one.projectId !== session.projectId ||
                one.state.status !== 'done'
            )
                return false;
            const ran = currentPlanOf(one.state);
            return ran !== null && planSignature(ran.steps) === signature;
        }).length;
        const words = session.title
            .replace(/[^\p{L}\p{N} ]/gu, ' ')
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 5)
            .join(' ');
        return {
            name: (words || 'Conductor plan').slice(0, 40),
            types: ticket.type === null ? [] : [ticket.type],
            timesRun: same + 1,
            matches: null,
        };
    }

    // ---------------------------------------------------------------- Planner turns

    /** Sends a turn to the Planner now, or keeps it for when its running turn ends. */
    private async queueTurn(
        scope: RunScope,
        session: ConductorSession,
        state: ConductorState,
        turn: ConductorState['pending'][number],
    ): Promise<ConductorState> {
        if (state.plannerMessageId !== null)
            return { ...state, pending: [...state.pending, turn].slice(-20) };
        return this.dispatch(scope, session, state, turn);
    }

    private async dispatch(
        scope: RunScope,
        session: ConductorSession,
        state: ConductorState,
        turn: ConductorState['pending'][number],
    ): Promise<ConductorState> {
        const now = this.deps.clock.now();
        const ticket = await scope.tickets.get(session.workspaceId, session.ticketId);
        const left = state.limits.budgetUsd - state.plannerCostUsd - (ticket?.spentUsd ?? 0);
        if (left <= 0.05) {
            return withMoment(
                { ...state, status: 'waiting', waitingOn: 'limit', limitHit: 'budget' },
                { id: this.deps.ids.next(), kind: 'limit', at: now, text: 'budget' },
            );
        }
        const conversation = await scope.chats.getConversation(session.conversationId);
        if (conversation === null)
            return { ...state, plannerError: 'The Planner conversation is gone.' };
        const earlier = await scope.chats.listMessages(conversation.id);
        const resumeSessionId =
            [...earlier]
                .reverse()
                .find((message) => message.role === 'assistant' && message.sessionId !== null)
                ?.sessionId ?? null;
        const project = await this.projectOn(session);
        const asked = ChatMessage.fromPerson({
            id: this.deps.ids.next(),
            conversationId: conversation.id,
            text: turn.text,
            model: 'opus',
            readCode: project !== null,
            context: null,
            now,
        });
        const jobId = this.deps.ids.next();
        const answer = ChatMessage.answer({
            id: this.deps.ids.next(),
            conversationId: conversation.id,
            model: 'opus',
            readCode: project !== null,
            context: null,
            jobId,
            now: new Date(now.getTime() + 1),
        });
        const payload: WorkerJob = {
            id: jobId,
            kind: JobKind.enum.chat,
            ticket: {
                id: conversation.id,
                key: 'CONDUCTOR',
                title: session.title,
                description: '',
            },
            project,
            needs: { repos: [], secrets: [], github: null },
            branch: PLANNER_BRANCH,
            node: { id: 'planner', title: 'Planner' },
            attempt: 1,
            inputs: {},
            agent: null,
            block: null,
            testRun: null,
            runIn: null,
            push: null,
            ciPoll: null,
            branchFrom: null,
            mergeSubTickets: null,
            chat: {
                conversationId: conversation.id,
                messageId: answer.id,
                text: turn.text,
                context: null,
                model: 'opus',
                readCode: project !== null,
                resumeSessionId,
                summary: earlier
                    .filter((message) => message.text.trim() !== '')
                    .slice(-12)
                    .map((message) => ({ role: message.role, text: message.text.slice(0, 1_500) })),
                limits: {
                    maxTurns: PLANNER_TURNS,
                    maxBudgetUsd: Math.max(
                        0.1,
                        Math.min(PLANNER_TURN_USD, Math.round(left * 100) / 100),
                    ),
                },
                editCode: false,
                mcpServers: [],
                conductor: { sessionId: session.id, turn: turn.kind },
            },
        };
        const job = Job.queue({
            id: jobId,
            workspaceId: session.workspaceId,
            ticketId: conversation.id,
            workerId: session.workerId,
            runId: answer.id,
            payload,
            now,
        });
        conversation.touch(session.workerId, now);
        await scope.chats.saveConversation(conversation);
        await scope.chats.addMessage(asked);
        await scope.chats.addMessage(answer);
        await scope.jobs.add(job);
        return {
            ...state,
            plannerMessageId: answer.id,
            plannerTurn: turn.kind as ConductorTurnKind,
            plannerError: null,
        };
    }

    private async stopPlanner(scope: RunScope, state: ConductorState): Promise<ConductorState> {
        if (state.plannerMessageId === null) return { ...state, pending: [] };
        const message = await scope.chats.getMessage(state.plannerMessageId);
        const now = this.deps.clock.now();
        if (message !== null && !message.over) {
            message.stop(now);
            await scope.chats.saveMessage(message);
            const job = message.jobId === null ? null : await scope.jobs.get(message.jobId);
            if (job !== null && !job.over) {
                job.cancel(now);
                await scope.jobs.save(job);
                await recordPartialUsage(scope, job, now);
            }
        }
        return {
            ...state,
            plannerMessageId: null,
            plannerTurn: null,
            pending: [],
            plannerCostUsd: state.plannerCostUsd + (message?.costUsd ?? 0),
        };
    }

    /** The project's repositories on the Planner's worker (read only); null without any. */
    private async projectOn(session: ConductorSession): Promise<JobProject | null> {
        const ticket = await this.deps.tickets.get(session.workspaceId, session.ticketId);
        const project = await this.deps.projects.get(
            session.userId,
            session.workspaceId,
            session.projectId,
        );
        const keys =
            ticket !== null && ticket.repos.length > 0 ? ticket.repos : project.defaultRepos;
        const all = await this.deps.repositories.list(session.workspaceId);
        const repositories: JobRepositorySpec[] = [];
        keys.forEach((key) => {
            const repository = all.find((one) => one.key === key);
            const folder = repository?.locations.find(
                (one) => one.workerId === session.workerId,
            )?.folder;
            if (repository === undefined || folder === undefined) return;
            repositories.push({
                key,
                name: repository.name,
                folder,
                mainBranch: repository.mainBranch,
                primary: repositories.length === 0,
                remoteUrl: repository.remoteUrl,
                useMcpJson: repository.useMcpJson,
            });
        });
        return repositories.length === 0 ? null : { id: project.id, repositories };
    }

    private async headerOf(
        session: ConductorSession,
        ticket: Ticket,
        state: ConductorState,
    ): Promise<string> {
        const project = await this.deps.projects.get(
            session.userId,
            session.workspaceId,
            session.projectId,
        );
        const workers = await this.deps.workers.list(session.workspaceId);
        return sessionHeader({
            sessionId: session.id,
            ticketKey: ticket.key,
            ticketTitle: ticket.title,
            projectName: project.name,
            repos: ticket.repos.length > 0 ? ticket.repos : project.defaultRepos,
            workerName: workers.find(({ id }) => id === session.workerId)?.name ?? 'worker',
            state,
        });
    }

    /** Every agent the Planner may name: Landed's, repositories' and machines'. */
    private async knownAgents(asker: Asker): Promise<KnownAgent[]> {
        const [contents, repositories, workers] = await Promise.all([
            this.deps.library.contentsOf(asker.userId, asker.workspaceId),
            this.deps.repositories.list(asker.workspaceId),
            this.deps.workers.list(asker.workspaceId),
        ]);
        const placed = await placedItems(this.deps.library, asker, repositories, workers);
        return [
            ...contents.agents.map((agent) => ({
                name: agent.name,
                place: 'landed' as const,
                ref: { landedId: agent.id },
            })),
            ...placed.agents.flatMap((agent): KnownAgent[] => {
                const use = agent.use as {
                    repo?: { repoKey: string; name: string };
                    machine?: { name: string };
                };
                if (use.repo !== undefined)
                    return [{ name: agent.name, place: 'repo', ref: { repo: use.repo } }];
                if (use.machine !== undefined)
                    return [{ name: agent.name, place: 'machine', ref: { machine: use.machine } }];
                return [];
            }),
        ];
    }

    // ---------------------------------------------------------------- reading

    /** Runs a change of a session under its ticket's lock; answers the session. */
    private async change(
        input: Asker & { sessionId: string },
        work: (
            scope: RunScope,
            session: ConductorSession,
            ticket: Ticket,
        ) => Promise<ConductorState>,
    ): Promise<ConductorSessionView> {
        await memberOf(this.deps.people, input, () => new ConductorNotFound());
        if (!Id.safeParse(input.sessionId).success) throw new ConductorNotFound();
        const found = await this.deps.transaction.runLocked(
            `conductor:${input.sessionId}`,
            (scope) => scope.conductor.get(input.sessionId),
        );
        if (found === null || found.workspaceId !== input.workspaceId)
            throw new ConductorNotFound();
        await this.deps.transaction.runLocked(`ticket:${found.ticketId}`, async (scope) => {
            const session = await scope.conductor.get(found.id);
            const ticket = await scope.tickets.get(found.workspaceId, found.ticketId);
            if (session === null || ticket === null) throw new ConductorNotFound();
            const next = await work(scope, session, ticket);
            session.update(next, this.deps.clock.now());
            await scope.conductor.save(session);
        });
        return this.view(input, found.id);
    }

    private async view(viewer: Asker, sessionId: string): Promise<ConductorSessionView> {
        if (!Id.safeParse(sessionId).success) throw new ConductorNotFound();
        return this.deps.transaction.runLocked(`conductor:${sessionId}`, async (scope) => {
            const session = await scope.conductor.get(sessionId);
            if (session === null || session.workspaceId !== viewer.workspaceId)
                throw new ConductorNotFound();
            const ticket = await scope.tickets.get(session.workspaceId, session.ticketId);
            if (ticket === null) throw new ConductorNotFound();
            const [project, workers, messages] = await Promise.all([
                this.deps.projects.get(viewer.userId, viewer.workspaceId, session.projectId),
                this.deps.workers.list(session.workspaceId),
                scope.chats.listMessages(session.conversationId),
            ]);
            const state = session.state;
            const planner =
                state.plannerMessageId === null
                    ? null
                    : (messages.find(({ id }) => id === state.plannerMessageId) ?? null);
            const runs: ConductorStepRun[] = ticket.run.runs
                .filter((run) => run.kind !== 'start' && run.kind !== 'done')
                .map((run) => {
                    const failures = run.data?.[TESTS_FAILURES_FIELD];
                    const summary = run.data?.[TESTS_SUMMARY_FIELD];
                    return {
                        step: run.nodeId,
                        runId: run.id,
                        attempt: run.attempt,
                        status: run.status,
                        output: run.output,
                        error: run.error,
                        costUsd: run.costUsd,
                        startedAt: run.startedAt,
                        finishedAt: run.finishedAt,
                        notes: run.notes === null ? null : run.notes.slice(0, 600),
                        superseded: run.superseded,
                        failures: typeof failures === 'string' ? failures.slice(0, 2_000) : null,
                        summary: typeof summary === 'string' ? summary.slice(0, 600) : null,
                    };
                });
            return {
                id: session.id,
                workspaceId: session.workspaceId,
                projectId: session.projectId,
                projectName: project.name,
                conversationId: session.conversationId,
                workerId: session.workerId,
                workerName: workers.find(({ id }) => id === session.workerId)?.name ?? 'worker',
                title: session.title,
                createdBy: session.userId,
                createdByName: session.userName,
                mine: session.userId === viewer.userId,
                ticket: {
                    id: ticket.id,
                    key: ticket.key,
                    number: ticket.number,
                    title: ticket.title,
                    type: ticket.type,
                    status: ticket.run.status,
                    reason: ticket.run.reason,
                    currentNodeId: ticket.run.currentNodeId,
                    branch: ticket.branch,
                    repos: [...ticket.repos],
                    pullRequests: [...ticket.run.pullRequests],
                    runCostUsd: ticket.spentUsd,
                    budgetUsd: ticket.budgetUsd,
                },
                state,
                runs,
                costUsd: state.plannerCostUsd + ticket.spentUsd + (planner?.costUsd ?? 0),
                plannerBusy: state.plannerMessageId !== null,
                plannerText:
                    planner === null || planner.over ? null : planner.text.slice(0, 4_000) || null,
                plannerStatusLine: planner === null || planner.over ? null : planner.statusLine,
                changeSets: messages
                    .filter((message) => message.suggestions.length > 0)
                    .map((message) => ({
                        messageId: message.id,
                        at: message.createdAt.toISOString(),
                        count: message.suggestions.length,
                    })),
                createdAt: session.createdAt.toISOString(),
                updatedAt: session.updatedAt.toISOString(),
            };
        });
    }
}

/** The plan that runs or waits for approval. */
export const currentPlanOf = (state: ConductorState): ConductorPlan | null =>
    state.plans.find(({ version }) => version === state.currentPlan) ?? null;

/** Replans counted against the limit: approved or applied ones. */
const replansUsed = (state: ConductorState): number =>
    state.replans.filter(({ status }) => status === 'approved' || status === 'autoApplied').length;

/** The recent-sessions line: "Waiting for you · “question”", "Done · PR #477 · 1 replan". */
function lineOf(state: ConductorState, ticket: Ticket | null): string {
    const open = state.questions.find(({ answer }) => answer === null);
    switch (state.status) {
        case 'waiting':
            if (state.waitingOn === 'question' && open !== undefined)
                return `Waiting for you · “${open.question}”`;
            if (state.waitingOn === 'plan') return 'Waiting for you · plan ready';
            if (state.waitingOn === 'replan') return 'Waiting for you · replan proposed';
            if (state.waitingOn === 'limit')
                return `Waiting for you · ${state.limitHit ?? 'a'} limit`;
            return 'Waiting for you';
        case 'done': {
            const prs = (ticket?.run.pullRequests ?? []).flatMap(({ number }) =>
                number === null ? [] : [`PR #${number}`],
            );
            const replans = state.replans.filter(
                ({ status }) => status === 'approved' || status === 'autoApplied',
            ).length;
            return [
                'Done',
                ...prs,
                replans > 0 ? `${replans} replan${replans === 1 ? '' : 's'}` : null,
                state.savedPipeline ? `saved as pipeline “${state.savedPipeline.name}”` : null,
            ]
                .filter(Boolean)
                .join(' · ');
        }
        case 'running': {
            const plan = currentPlanOf(state);
            const index = plan?.steps.findIndex(({ id }) => id === ticket?.run.currentNodeId) ?? -1;
            return plan === null ? 'Running' : `Running · ${index + 1} of ${plan.steps.length}`;
        }
        default:
            return state.status.charAt(0).toUpperCase() + state.status.slice(1);
    }
}

/** Whether the conversation is a Conductor Planner's. */
export const isConductorConversation = (conversation: ChatConversation): boolean =>
    conversation.kind === ChatKind.Conductor;

/** A plan's step and agent sequence, for "the same plan" (kind and agent of each step). */
export function planSignature(steps: ConductorPlan['steps']): string {
    return steps
        .map(
            (step) =>
                `${step.kind === 'writeTests' || step.kind === 'runTests' ? 'agent' : step.kind}:${step.agent === null ? '' : JSON.stringify(step.agent)}`,
        )
        .join('|');
}

/** The same signature for a saved pipeline: its agent and push blocks, top to bottom. */
function graphSignature(graph: { readonly nodes: readonly PipelineNode[] }): string {
    return [...graph.nodes]
        .filter((node) => node.kind === 'agent' || node.kind === 'push' || node.kind === 'block')
        .sort((a, b) => a.position.y - b.position.y)
        .map((node) => {
            if (node.kind === 'push') return 'push:';
            if (node.kind === 'block') return 'flow:';
            const agent =
                node.agentId !== null
                    ? { landedId: node.agentId }
                    : node.repoAgent !== null
                      ? { repo: node.repoAgent }
                      : node.machineAgent !== null
                        ? { machine: node.machineAgent }
                        : null;
            return `agent:${agent === null ? '' : JSON.stringify(agent)}`;
        })
        .join('|');
}

/** A ticket title from a goal: its first sentence, cut short. */
function titleOf(goal: string): string {
    const line = goal.split('\n')[0]?.trim() ?? '';
    const sentence = (/^(.+?[.!?])(\s|$)/.exec(line)?.[1] ?? line).replace(/[.]$/, '');
    const title = sentence.length > 80 ? `${sentence.slice(0, 79)}…` : sentence;
    return title || 'Conductor ticket';
}
