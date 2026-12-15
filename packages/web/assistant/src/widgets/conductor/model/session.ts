import type {
    ConductorPlan,
    ConductorSessionView,
    ConductorStep,
    ConductorStepRun,
} from '@landed/contracts';

/** The plan that runs or waits for approval. */
export const currentPlanOf = (session: ConductorSessionView): ConductorPlan | null =>
    session.state.plans.find(({ version }) => version === session.state.currentPlan) ?? null;

/** What a step of the running plan is doing. */
export type StepState = 'done' | 'running' | 'failed' | 'waiting' | 'pending' | 'stopped';

export interface StepView {
    readonly step: ConductorStep;
    readonly index: number;
    readonly state: StepState;
    /** Its last run (not left behind by a jump back), if it ran. */
    readonly run: ConductorStepRun | null;
    /** Every run of it, oldest first. */
    readonly runs: readonly ConductorStepRun[];
}

/** The plan's steps with what their runs say. */
export function stepViews(session: ConductorSessionView, plan: ConductorPlan): StepView[] {
    return plan.steps.map((step, index) => {
        const runs = session.runs.filter((run) => run.step === step.id);
        const live = runs.filter((run) => !run.superseded);
        const run = live.at(-1) ?? null;
        let state: StepState = 'pending';
        if (run !== null) {
            if (run.status === 'running' || run.status === 'queued') state = 'running';
            else if (run.status === 'waiting') state = 'waiting';
            else if (run.status === 'stopped') state = 'stopped';
            else if (run.status === 'stuck' || run.output === 'failed' || run.error !== null)
                state = 'failed';
            else state = 'done';
        }
        return { step, index, state, run, runs };
    });
}

/** "1m 30s · $0.12" for a finished run. */
export function runMs(run: ConductorStepRun | null): number {
    if (run === null) return 0;
    const end = run.finishedAt === null ? Date.now() : Date.parse(run.finishedAt);
    return end - Date.parse(run.startedAt);
}

/** The phase rail's phases before there is a plan. */
export const PHASES = ['Understand', 'Questions', 'Plan', 'Run', 'Done'] as const;

/** Which phase the session is in, by index into `PHASES`. */
export function phaseOf(session: ConductorSessionView): number {
    const { state } = session;
    if (state.status === 'done') return 4;
    if (state.plans.length > 0 && state.runStartedAt !== null) return 3;
    if (state.plans.length > 0) return 2;
    if (state.questions.length > 0) return 1;
    return 0;
}
