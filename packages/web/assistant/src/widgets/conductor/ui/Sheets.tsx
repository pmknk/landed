import type { ConductorPlan, ConductorSessionView, ConductorStep } from '@landed/contracts';
import { Button, Textarea } from '@landed/design-system';
import {
    ArrowDown,
    ArrowUp,
    BookOpen,
    Brain,
    FolderGit2,
    Monitor,
    Pencil,
    Plug,
    Wand2,
    X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { clock, estimate, usd } from '../../../entities/conductor';
import { cx } from '../../../shared/lib/cx';
import { useConductorLogs } from '../model/logs';
import type { StepTab } from '../model/sheets';
import { Kbd } from './Kbd';
import { EnvChip, PlaceChip, StepAvatar, repoOf } from './parts';

/** A sheet's frame: title, its key, close; it slides over (narrow) or sits beside the flow. */
export function Sheet({
    side,
    title,
    subtitle,
    keys,
    onClose,
    footer,
    children,
    overlay,
    wide = false,
}: {
    readonly side: 'left' | 'right';
    readonly title: string;
    readonly subtitle?: ReactNode;
    readonly keys: string;
    readonly onClose: () => void;
    readonly footer?: ReactNode;
    readonly children: ReactNode;
    readonly overlay: boolean;
    /** Wider, for a log. */
    readonly wide?: boolean;
}) {
    return (
        <aside
            aria-label={title}
            className={cx(
                'z-20 flex shrink-0 flex-col rounded-[16px] transition-[width] duration-300 ease-[var(--ease-out)]',
                wide ? 'w-[min(46rem,calc(100vw-1.5rem))]' : 'w-[min(28rem,100vw)]',
                'border border border-line bg-background shadow-[0_16px_40px_-20px_rgba(0,0,0,0.35)]',
                overlay ? 'absolute top-3 bottom-3' : 'my-3',
                side === 'left' ? (overlay ? 'start-3' : 'ms-3') : overlay ? 'end-3' : 'me-3',
            )}
        >
            <div className="flex items-start gap-3 px-6 pt-5 pb-3">
                <div className="min-w-0 flex-1">
                    <h2 className="text-[1.25rem] leading-7 font-semibold">{title}</h2>
                    {subtitle ? (
                        <p className="text-body-lg text-muted-foreground">{subtitle}</p>
                    ) : null}
                </div>
                <Kbd>{keys}</Kbd>
                <Button variant="ghost" size="icon" aria-label={`Close ${title}`} onClick={onClose}>
                    <X aria-hidden="true" />
                </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">{children}</div>
            {footer ? (
                <div className="flex items-center gap-3 border-t border-line px-6 py-4">
                    {footer}
                </div>
            ) : null}
        </aside>
    );
}

function Label({ children, right }: { readonly children: ReactNode; readonly right?: ReactNode }) {
    return (
        <div className="mt-5 mb-2 flex items-center">
            <h3 className="text-caption font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                {children}
            </h3>
            <span className="ms-auto">{right}</span>
        </div>
    );
}

function Pill({
    icon,
    children,
    dim,
}: {
    readonly icon: ReactNode;
    readonly children: ReactNode;
    readonly dim?: boolean;
}) {
    return (
        <span
            className={cx(
                'inline-flex h-6 items-center gap-1 rounded-[6px] border border-line-2 px-2 text-body',
                dim && 'text-faint',
            )}
        >
            <span aria-hidden="true">{icon}</span>
            {children}
        </span>
    );
}

/** Context (⌘1): the ticket, what the Planner read, and what it found, by place. */
export function ContextSheet({
    session,
    plan,
    overlay,
    onClose,
}: {
    readonly session: ConductorSessionView;
    readonly plan: ConductorPlan | null;
    readonly overlay: boolean;
    readonly onClose: () => void;
}) {
    const steps = plan?.steps ?? [];
    const byPlace = (place: ConductorStep['place']) => [
        ...new Set(steps.filter((step) => step.place === place).map((step) => step.agentName)),
    ];
    const skills = [...new Set(steps.flatMap(({ skills }) => skills))];
    const mcp = [...new Set(steps.flatMap(({ mcp: one }) => one))];
    const envs = [
        ...new Set(
            steps.flatMap((step) => (step.tests?.environment ? [step.tests.environment] : [])),
        ),
    ];
    const memories = memoriesOf(session, plan);
    return (
        <Sheet side="left" title="Context" keys="⌘1" onClose={onClose} overlay={overlay}>
            <Label>Ticket</Label>
            <p className="flex flex-wrap items-center gap-2 text-body">
                <span className="font-mono text-mono-sm text-link">{session.ticket.key}</span>
                {session.ticket.type ? (
                    <span className="rounded-[5px] bg-muted-bg px-1.5">{session.ticket.type}</span>
                ) : null}
                <span className="rounded-[5px] bg-muted-bg px-1.5">{session.ticket.status}</span>
                <span className="text-muted-foreground">{session.createdByName}</span>
            </p>
            <p className="mt-2 text-[1.0625rem] font-semibold">{session.ticket.title}</p>
            <p className="mt-1 font-mono text-mono-sm text-text-2">
                {session.ticket.branch} · {session.workerName}
            </p>
            {session.state.understanding !== null ? (
                <>
                    <Label>Understood</Label>
                    <p className="text-body-lg">{session.state.understanding.summary}</p>
                    <p className="mt-1 text-body text-muted-foreground">
                        {session.state.understanding.criteria.length} acceptance criteria
                        {session.state.jiraKey ? ` · ${session.state.jiraKey}` : ''}
                    </p>
                    <Label>Read</Label>
                    <ul className="flex flex-col gap-1.5">
                        {session.state.understanding.read.map((one) => (
                            <li key={one.label} className="text-body">
                                <span className="font-medium">{one.label}</span>{' '}
                                <span className="text-muted-foreground">{one.detail}</span>
                            </li>
                        ))}
                    </ul>
                </>
            ) : null}
            <Label>Memory ({memories.length})</Label>
            {memories.length === 0 ? (
                <p className="text-body text-muted-foreground">No memory shaped this plan yet.</p>
            ) : (
                <ul className="flex flex-col gap-1.5">
                    {memories.map((memory) => (
                        <li
                            key={memory.name}
                            className="flex flex-col rounded-[8px] bg-muted-bg px-3 py-2 text-body"
                        >
                            <span className="flex items-center gap-1.5 font-medium">
                                <Brain
                                    aria-hidden="true"
                                    className="size-3.5 text-muted-foreground"
                                />
                                {memory.name}
                                {memory.steps.length > 0 ? (
                                    <span className="ms-auto text-small font-normal text-faint">
                                        {memory.steps.join(', ')}
                                    </span>
                                ) : null}
                            </span>
                            {memory.why ? (
                                <span className="text-muted-foreground">{memory.why}</span>
                            ) : null}
                        </li>
                    ))}
                </ul>
            )}
            <Label>Repositories</Label>
            <ul className="flex flex-col gap-1.5">
                {session.ticket.repos.map((repo) => (
                    <li key={repo} className="flex items-center gap-2 text-body">
                        <FolderGit2 aria-hidden="true" className="size-4 text-muted-foreground" />
                        <span className="font-mono text-mono">{repo}</span>
                    </li>
                ))}
            </ul>
            <Label right={<span className="text-small text-faint">in the plan</span>}>
                Found, by place
            </Label>
            <div className="flex flex-col gap-3 text-body">
                {byPlace('machine').length > 0 ? (
                    <div>
                        <p className="flex items-center gap-1.5 font-medium">
                            <Monitor aria-hidden="true" className="size-4" /> {session.workerName}{' '}
                            <span className="font-normal text-faint">machine</span>
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5 ps-5">
                            {byPlace('machine').map((name) => (
                                <Pill key={name} icon={<Monitor className="size-3" />}>
                                    {name}
                                </Pill>
                            ))}
                            {mcp.map((name) => (
                                <Pill key={name} icon={<Plug className="size-3" />}>
                                    {name}
                                </Pill>
                            ))}
                        </div>
                    </div>
                ) : null}
                <div>
                    <p className="flex items-center gap-1.5 font-medium">
                        <PlaceChip place="landed" /> Landed
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 ps-5">
                        {byPlace('landed').map((name) => (
                            <Pill key={name} icon={<span className="text-[0.6rem]">▢</span>}>
                                {name}
                            </Pill>
                        ))}
                        {skills.map((name) => (
                            <Pill key={name} icon={<BookOpen className="size-3" />}>
                                {name}
                            </Pill>
                        ))}
                    </div>
                </div>
                {byPlace('repo').length > 0 ? (
                    <div>
                        <p className="flex items-center gap-1.5 font-medium">
                            <FolderGit2 aria-hidden="true" className="size-4" /> Repositories
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5 ps-5">
                            {byPlace('repo').map((name) => (
                                <Pill key={name} icon={<FolderGit2 className="size-3" />}>
                                    {name}
                                </Pill>
                            ))}
                        </div>
                    </div>
                ) : null}
                {session.state.drafts.length > 0 || envs.length > 0 ? (
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <p className="flex items-center gap-1.5 font-medium">
                                <Wand2 aria-hidden="true" className="size-4 text-tile-4-text" />{' '}
                                Draft
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {session.state.drafts.map(({ name }) => (
                                    <Pill key={name} icon={<Wand2 className="size-3" />}>
                                        {name}
                                    </Pill>
                                ))}
                            </div>
                        </div>
                        <div>
                            <p className="font-medium text-ok-text">Environments</p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {envs.map((env) => (
                                    <EnvChip key={env} name={env} />
                                ))}
                            </div>
                        </div>
                    </div>
                ) : null}
            </div>
        </Sheet>
    );
}

/** Plan (⌘2): the plan's step inspector, its instruction editable as a diff. */
export function PlanSheet({
    session,
    plan,
    stepId,
    overlay,
    busy,
    onStep,
    onClose,
    onSave,
    onRevert,
    onSaveDraft,
    tab,
    onTab,
}: {
    readonly session: ConductorSessionView;
    readonly plan: ConductorPlan;
    readonly stepId: string | null;
    readonly tab: StepTab;
    readonly onTab: (tab: StepTab) => void;
    readonly overlay: boolean;
    readonly busy: boolean;
    readonly onStep: (step: string) => void;
    readonly onClose: () => void;
    readonly onSave: (step: string, instruction: string) => void;
    readonly onRevert: (step: string) => void;
    readonly onSaveDraft: (name: string) => void;
}) {
    const index = Math.max(
        0,
        plan.steps.findIndex(({ id }) => id === stepId),
    );
    const step = plan.steps[index];
    const logs = useConductorLogs();
    const [text, setText] = useState(step?.instruction ?? '');
    const [editing, setEditing] = useState(false);
    useEffect(() => {
        setText(step?.instruction ?? '');
        setEditing(false);
    }, [step?.id, step?.instruction]);
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target?.tagName === 'TEXTAREA' || target?.tagName === 'INPUT') return;
            if (event.key === 'ArrowDown' && plan.steps[index + 1])
                onStep(plan.steps[index + 1]?.id ?? '');
            if (event.key === 'ArrowUp' && plan.steps[index - 1])
                onStep(plan.steps[index - 1]?.id ?? '');
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [index, onStep, plan.steps]);
    if (step === undefined) return null;
    const draft =
        step.agent !== null && 'draft' in step.agent
            ? session.state.drafts.find(({ name }) => name === step.agentName)
            : undefined;
    const ran = session.runs.some((run) => run.step === step.id && !run.superseded);
    const hasLog = logs.slots !== null && session.runs.some((run) => run.step === step.id);
    const shown: StepTab = hasLog ? tab : 'details';
    const canEdit = !ran && session.state.status !== 'done' && session.state.status !== 'stopped';
    return (
        <Sheet
            side="right"
            title={`Plan v${plan.version}`}
            subtitle={`Step ${index + 1} of ${plan.steps.length} · inspector`}
            keys="⌘2"
            onClose={onClose}
            overlay={overlay}
            wide={shown === 'log'}
            footer={
                shown === 'log' ? null : (
                    <>
                        {editing ? (
                            <>
                                <Button
                                    onClick={() => onSave(step.id, text)}
                                    disabled={
                                        busy || text.trim() === '' || text === step.instruction
                                    }
                                >
                                    Save step
                                </Button>
                                <Button
                                    variant="ghost"
                                    onClick={() => {
                                        setText(step.instruction);
                                        setEditing(false);
                                    }}
                                >
                                    Cancel
                                </Button>
                            </>
                        ) : (
                            <Button
                                variant="secondary"
                                onClick={() => setEditing(true)}
                                disabled={!canEdit}
                            >
                                <Pencil aria-hidden="true" />
                                Edit instruction
                            </Button>
                        )}
                        <span className="ms-auto flex items-center gap-1 text-small text-faint">
                            <Kbd>
                                <ArrowUp className="size-3" />
                            </Kbd>
                            <Kbd>
                                <ArrowDown className="size-3" />
                            </Kbd>
                            step
                        </span>
                    </>
                )
            }
        >
            <div className="flex items-start gap-3">
                <StepAvatar step={step} />
                <div className="min-w-0 flex-1">
                    <p className="text-[1.25rem] leading-7 font-semibold">{step.title}</p>
                    <p className="flex flex-wrap items-center gap-2 text-body-lg text-muted-foreground">
                        {step.agentName}
                        <PlaceChip
                            place={step.place}
                            worker={session.workerName}
                            repo={repoOf(step)}
                        />
                    </p>
                </div>
                <p className="text-end text-body text-muted-foreground tabular-nums">
                    {estimate(step.estimateMinutes)}
                    <br />
                    {step.estimateUsd !== null ? `~${usd(step.estimateUsd)}` : ''}
                </p>
            </div>
            {hasLog ? (
                <div
                    role="tablist"
                    aria-label="Step"
                    className="mt-4 mb-1 flex gap-0.5 rounded-[8px] bg-muted-bg p-0.5"
                >
                    {(
                        [
                            ['details', 'Details'],
                            ['log', 'Log'],
                        ] as const
                    ).map(([key, label]) => (
                        <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={shown === key}
                            onClick={() => onTab(key)}
                            className={cx(
                                'h-7 flex-1 rounded-[6px] text-body transition-colors',
                                shown === key
                                    ? 'bg-background font-medium shadow-[0_0_0_1px_var(--line-2)]'
                                    : 'text-text-2 hover:text-foreground',
                            )}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            ) : null}
            {shown === 'log' && logs.slots !== null ? (
                <div key={`log:${step.id}`} className="mt-3" data-enter="">
                    {logs.slots.full(step.id)}
                    <a
                        className="mt-3 inline-block text-small text-muted-foreground hover:text-link"
                        href={`/projects/${session.projectId}/tickets/${session.ticket.number}?tab=run`}
                    >
                        Open in ticket ↗
                    </a>
                </div>
            ) : (
                <>
                    <Label
                        right={
                            step.original !== null ? (
                                <span className="rounded-[5px] bg-info-bg px-1.5 text-caption font-semibold tracking-[0.08em] text-info-text">
                                    CHANGED
                                </span>
                            ) : null
                        }
                    >
                        Instruction
                    </Label>
                    {editing ? (
                        <Textarea
                            value={text}
                            onChange={(event) => setText(event.target.value)}
                            rows={5}
                            aria-label="Instruction"
                            autoFocus
                        />
                    ) : step.original !== null ? (
                        <div className="flex flex-col overflow-hidden rounded-[10px] border border-line text-body-lg">
                            <p className="flex gap-2 bg-err-bg px-3 py-2 text-err-text">
                                <span aria-hidden="true">−</span>
                                <s>{step.original}</s>
                            </p>
                            <p className="flex gap-2 bg-ok-bg px-3 py-2 text-ok-text">
                                <span aria-hidden="true">+</span>
                                <span className="text-foreground">{step.instruction}</span>
                            </p>
                        </div>
                    ) : (
                        <p className="rounded-[10px] bg-muted-bg px-3 py-2 text-body-lg">
                            {step.instruction}
                        </p>
                    )}
                    {step.original !== null && !editing ? (
                        <p className="mt-2 flex items-center text-body text-muted-foreground">
                            <Pencil aria-hidden="true" className="me-1.5 size-3.5" />
                            Edited by{' '}
                            {step.editedBy === session.createdByName ? 'you' : step.editedBy}
                            {step.editedAt ? ` · ${clock(step.editedAt)}` : ''}
                            <button
                                type="button"
                                className="ms-auto text-text-2 hover:text-link"
                                onClick={() => onRevert(step.id)}
                                disabled={!canEdit}
                            >
                                Revert
                            </button>
                        </p>
                    ) : null}
                    {step.rules.length > 0 ? (
                        <>
                            <Label>Rules from steers</Label>
                            <ul className="flex flex-col gap-1">
                                {step.rules.map((rule) => (
                                    <li key={rule} className="text-body text-err-text">
                                        ⊘ {rule}
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : null}
                    {step.why ? (
                        <>
                            <Label>Why this agent</Label>
                            <p className="text-body-lg text-text-2">{step.why}</p>
                        </>
                    ) : null}
                    {draft !== undefined ? (
                        <p className="mt-2 flex gap-4 text-body">
                            {draft.savedAgentId === null ? (
                                <button
                                    type="button"
                                    className="text-link hover:underline"
                                    onClick={() => onSaveDraft(draft.name)}
                                    disabled={busy}
                                >
                                    Save draft to library
                                </button>
                            ) : (
                                <span className="text-ok-text">Saved to the library</span>
                            )}
                        </p>
                    ) : null}
                    {step.skills.length > 0 ? (
                        <>
                            <Label>Skills</Label>
                            <ul className="flex flex-col gap-1.5">
                                {step.skills.map((skill) => (
                                    <li
                                        key={skill}
                                        className="flex items-center gap-2 rounded-[8px] bg-muted-bg px-3 py-2"
                                    >
                                        <BookOpen
                                            aria-hidden="true"
                                            className="size-4 text-muted-foreground"
                                        />
                                        <span className="font-mono text-mono">{skill}</span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : null}
                    {step.memoryIds.length > 0 ? (
                        <>
                            <Label>Memory</Label>
                            <ul className="flex flex-col gap-1.5">
                                {step.memoryIds.map((id) => (
                                    <li
                                        key={id}
                                        className="flex items-center gap-2 rounded-[8px] bg-muted-bg px-3 py-2"
                                    >
                                        <Brain
                                            aria-hidden="true"
                                            className="size-4 text-muted-foreground"
                                        />
                                        {session.state.understanding?.memories.find(
                                            (one) => one.id === id,
                                        )?.name ?? id}
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : null}
                    {step.mcp.length > 0 ? (
                        <>
                            <Label>MCP</Label>
                            <ul className="flex flex-col gap-1.5">
                                {step.mcp.map((server) => (
                                    <li
                                        key={server}
                                        className="flex items-center gap-2 rounded-[8px] bg-muted-bg px-3 py-2"
                                    >
                                        <Plug
                                            aria-hidden="true"
                                            className="size-4 text-muted-foreground"
                                        />
                                        <span className="font-mono text-mono">{server}</span>
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : null}
                    <Label>Can touch</Label>
                    <div className="flex flex-wrap gap-1.5 text-body">
                        {step.repos !== null && step.repos.length > 0 ? (
                            step.repos.map((repo) => (
                                <span
                                    key={repo}
                                    className="rounded-[6px] bg-ok-bg px-2 py-0.5 text-ok-text"
                                >
                                    {repo} · {step.kind === 'runTests' ? 'read' : 'write'}
                                </span>
                            ))
                        ) : (
                            <span className="rounded-[6px] bg-muted-bg px-2 py-0.5">
                                the ticket’s repositories
                            </span>
                        )}
                        {step.place === 'machine' ? (
                            <span className="rounded-[6px] bg-muted-bg px-2 py-0.5">
                                runs on {session.workerName}
                            </span>
                        ) : null}
                        {step.tests?.environment ? <EnvChip name={step.tests.environment} /> : null}
                    </div>
                </>
            )}
        </Sheet>
    );
}

/** Tests (⌘3): the test plan from the plan's steps; drafts and results come from the ticket. */
export function TestsSheet({
    session,
    plan,
    overlay,
    onClose,
    ticketTests,
}: {
    readonly session: ConductorSessionView;
    readonly plan: ConductorPlan | null;
    readonly overlay: boolean;
    readonly onClose: () => void;
    readonly ticketTests: ReactNode;
}) {
    const [tab, setTab] = useState<'plan' | 'drafts'>('plan');
    const testSteps = (plan?.steps ?? []).filter(
        ({ kind }) => kind === 'writeTests' || kind === 'runTests',
    );
    const ids = [...new Set(testSteps.flatMap((step) => step.tests?.testIds ?? []))];
    const envs = [
        ...new Set(
            testSteps.flatMap((step) => (step.tests?.environment ? [step.tests.environment] : [])),
        ),
    ];
    const toWrite = new Set(
        testSteps
            .filter(({ kind }) => kind === 'writeTests')
            .flatMap((step) => step.tests?.testIds ?? []),
    );
    return (
        <Sheet
            side="right"
            title="Tests"
            subtitle={`${session.ticket.key} · ${ids.length} tests · ${envs.length} environment${envs.length === 1 ? '' : 's'}`}
            keys="⌘3"
            onClose={onClose}
            overlay={overlay}
        >
            <div
                role="tablist"
                aria-label="Tests"
                className="mb-3 flex gap-0.5 rounded-[8px] bg-muted-bg p-0.5"
            >
                {(
                    [
                        ['plan', 'Plan'],
                        ['drafts', 'Drafts & results'],
                    ] as const
                ).map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        onClick={() => setTab(key)}
                        className={cx(
                            'h-7 flex-1 rounded-[6px] text-body',
                            tab === key
                                ? 'bg-background font-medium shadow-[0_0_0_1px_var(--line-2)]'
                                : 'text-text-2',
                        )}
                    >
                        {label}
                    </button>
                ))}
            </div>
            {tab === 'plan' ? (
                <>
                    <p className="text-body-lg text-text-2">
                        <span className="font-medium text-tile-4-text">Planner</span> picked these
                        tests for the plan’s Write tests and Run tests steps; QA writes what is
                        missing.
                    </p>
                    <Label
                        right={<span className="text-small text-faint">{ids.length} picked</span>}
                    >
                        Existing and to write
                    </Label>
                    <ul className="flex flex-col divide-y divide-line">
                        {ids.map((id) => (
                            <li key={id} className="flex items-center gap-2 py-2">
                                <span className="font-mono text-mono font-semibold">{id}</span>
                                {toWrite.has(id) ? (
                                    <span className="ms-auto rounded-[5px] bg-tile-4 px-1.5 text-small text-tile-4-text">
                                        to write
                                    </span>
                                ) : (
                                    <span className="ms-auto text-small text-faint">existing</span>
                                )}
                            </li>
                        ))}
                    </ul>
                    <Label>Environments</Label>
                    <div className="grid grid-cols-2 gap-2">
                        {envs.map((env) => (
                            <div key={env} className="rounded-[10px] border border-line px-3 py-2">
                                <EnvChip name={env} />
                                <p className="mt-1 text-body text-muted-foreground">
                                    {testSteps
                                        .filter((step) => step.tests?.environment === env)
                                        .map(({ title }) => title)
                                        .join(', ')}
                                </p>
                            </div>
                        ))}
                    </div>
                </>
            ) : (
                ticketTests
            )}
        </Sheet>
    );
}

/** The memories that shaped the plan, with the steps that read them. */
export function memoriesOf(
    session: ConductorSessionView,
    plan: ConductorPlan | null,
): { name: string; why: string; steps: string[] }[] {
    const cited = session.state.understanding?.memories ?? [];
    const byId = new Map(cited.filter(({ id }) => id !== '').map((one) => [one.id, one]));
    const rows = cited.map((one) => ({ name: one.name, why: one.why, steps: [] as string[] }));
    for (const step of plan?.steps ?? []) {
        for (const id of step.memoryIds) {
            const known = byId.get(id);
            const row = rows.find((one) => one.name === (known?.name ?? id));
            if (row !== undefined) row.steps.push(step.title);
            else rows.push({ name: known?.name ?? id.slice(0, 8), why: '', steps: [step.title] });
        }
    }
    return rows;
}
