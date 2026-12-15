import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import type { ConductorMode } from '@landed/contracts';
import {
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { projectQueries, repositoryQueries } from '@landed/web-projects';
import { useApiClient, useDocumentTitle } from '@landed/web-shell';
import { workerQueries } from '@landed/web-workers';
import {
    ArrowRight,
    Check,
    ChevronDown,
    FolderKanban,
    GitBranch,
    Hash,
    ListChecks,
    Monitor,
    SlidersHorizontal,
    Ticket,
    X,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import {
    ConductorMark,
    DOT_CLASS,
    conductorQueries,
    pillOf,
    useStartConductor,
    usd,
} from '../../../entities/conductor';
import { chatTimeAgo } from '../../../entities/agent-chat';
import { cx } from '../../../shared/lib/cx';
import { ConductorChrome, Kbd } from '../../../widgets/conductor';

export interface ConductorStartPageProps {
    readonly workspaceId: string;
}

const MODES: readonly { value: ConductorMode; label: string; hint: string }[] = [
    {
        value: 'approve',
        label: 'Approve plan',
        hint: 'Nothing runs until you approve; replans wait too.',
    },
    {
        value: 'auto',
        label: 'Auto',
        hint: 'The plan runs at once; replans are applied and logged.',
    },
    {
        value: 'autoConfirmAgents',
        label: 'Auto + confirm new agents',
        hint: 'Runs on its own unless a plan needs a draft agent.',
    },
];

/** A Jira key (`FCA-22816`) and a design link found in the goal. */
function chipsOf(goal: string): { jira: string | null; design: string | null } {
    const jira = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/.exec(goal)?.[1] ?? null;
    const design = /(https?:\/\/(?:www\.)?figma\.com\/\S+)/i.exec(goal)?.[1] ?? null;
    return { jira, design };
}

/**
 * `/conductor/new`: one question, "What should get done?", the goal box with a Jira key and
 * a design link as chips, project / repos / worker / mode as quiet inline selectors, and the
 * recent sessions. Start creates the ticket and the page becomes its session.
 */
export function ConductorStartPage({ workspaceId }: ConductorStartPageProps) {
    useDocumentTitle('Conductor');
    const api = useApiClient();
    const navigate = useNavigate();
    const goalId = useId();
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const sessions = useQuery(conductorQueries.list(api, workspaceId));
    const start = useStartConductor(workspaceId);
    const [goal, setGoal] = useState('');
    const [extra, setExtra] = useState<{ jira: string | null; design: string | null }>({
        jira: null,
        design: null,
    });
    const [projectId, setProjectId] = useState<string | null>(null);
    const [repos, setRepos] = useState<string[] | null>(null);
    const [workerId, setWorkerId] = useState<string | null>(null);
    const [mode, setMode] = useState<ConductorMode>('approve');
    const project =
        projects.data?.projects.find(({ id }) => id === projectId) ?? projects.data?.projects[0];
    const projectRepos = useMemo(
        () =>
            (repositories.data?.repositories ?? []).filter((repository) =>
                project?.repositoryIds.includes(repository.id),
            ),
        [repositories.data, project],
    );
    const chosenRepos = repos ?? projectRepos.map(({ key }) => key);
    const online = (workers.data?.workers ?? []).filter(({ status }) => status === 'online');
    const worker =
        online.find(({ id }) => id === workerId) ??
        online.find((one) =>
            projectRepos.every((repository) =>
                repository.locations.some((location) => location.workerId === one.id),
            ),
        ) ??
        online[0];
    const found = chipsOf(goal);
    const jira = extra.jira ?? found.jira;
    const design = extra.design ?? found.design;
    const nextKey = project === undefined ? null : `${project.key}-…`;

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') void navigate({ to: '/' });
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [navigate]);

    const submit = () => {
        if (project === undefined || worker === undefined || goal.trim() === '') return;
        start.mutate(
            {
                projectId: project.id,
                goal: goal.trim(),
                ticketNumber: null,
                repos: chosenRepos,
                workerId: worker.id,
                mode,
                jiraKey: jira,
                designUrl: design,
                type: null,
            },
            {
                onSuccess: (session) =>
                    void navigate({ to: '/conductor/$key', params: { key: session.ticket.key } }),
            },
        );
    };

    const recent = sessions.data?.sessions ?? [];
    return (
        <ConductorChrome
            close={
                <Button variant="ghost" size="icon" aria-label="Back to Landed" asChild>
                    <Link to="/">
                        <X aria-hidden="true" />
                    </Link>
                </Button>
            }
        >
            <main className="flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-[48rem] flex-col items-center px-6 pt-16 pb-10">
                    <ConductorMark size="hero" />
                    <h1 className="mt-7 text-center text-[2.75rem] leading-[3.25rem] font-bold tracking-[-0.02em]">
                        What should get done?
                    </h1>
                    <p className="mt-3 max-w-[36rem] text-center text-body-lg text-muted-foreground">
                        Describe the outcome. Conductor reads the context, asks what it can’t
                        decide, plans with your agents and runs it while you steer.
                    </p>
                    <form
                        className="mt-9 w-full max-w-[42rem] rounded-[14px] border border-primary/60 bg-background p-5 shadow-[0_0_0_4px_var(--info-bg)]"
                        onSubmit={(event) => {
                            event.preventDefault();
                            submit();
                        }}
                    >
                        <label htmlFor={goalId} className="sr-only">
                            What should get done?
                        </label>
                        <textarea
                            id={goalId}
                            value={goal}
                            onChange={(event) => setGoal(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' && !event.shiftKey) {
                                    event.preventDefault();
                                    submit();
                                }
                            }}
                            rows={3}
                            placeholder="Lock accounts after 5 failed sign-ins…"
                            className="max-h-60 min-h-24 w-full resize-none bg-transparent text-[1.25rem] leading-8 outline-none [field-sizing:content] placeholder:text-faint focus:outline-none focus-visible:shadow-none focus-visible:outline-none"
                        />
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                            {jira !== null ? (
                                <Chip
                                    icon={<ListChecks className="size-3.5" />}
                                    onRemove={() => setExtra((now) => ({ ...now, jira: '' }))}
                                >
                                    {jira} · Jira
                                </Chip>
                            ) : null}
                            {design ? (
                                <Chip
                                    icon={<Hash className="size-3.5" />}
                                    onRemove={() => setExtra((now) => ({ ...now, design: '' }))}
                                >
                                    Figma · {designName(design)}
                                </Chip>
                            ) : null}
                            <span className="ms-auto flex items-center gap-2">
                                <span className="hidden items-center gap-1 text-small text-faint sm:flex">
                                    <Kbd>⇧</Kbd>
                                    <Kbd>↵</Kbd> new line
                                </span>
                                <Button
                                    type="submit"
                                    size="lg"
                                    disabled={
                                        start.isPending ||
                                        goal.trim() === '' ||
                                        project === undefined ||
                                        worker === undefined
                                    }
                                >
                                    Start
                                    <ArrowRight aria-hidden="true" />
                                </Button>
                            </span>
                        </div>
                    </form>
                    {start.isError ? (
                        <p role="alert" className="mt-3 text-body text-err-text">
                            {start.error.message}
                        </p>
                    ) : null}
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-body text-muted-foreground">
                        <Selector
                            icon={<FolderKanban className="size-4" />}
                            label="Project"
                            value={project?.name ?? '—'}
                        >
                            <DropdownMenuRadioGroup
                                value={project?.id ?? ''}
                                onValueChange={(value) => {
                                    setProjectId(value);
                                    setRepos(null);
                                }}
                            >
                                {(projects.data?.projects ?? []).map((one) => (
                                    <DropdownMenuRadioItem key={one.id} value={one.id}>
                                        {one.name}
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </Selector>
                        <Dot />
                        <Selector
                            icon={<GitBranch className="size-4" />}
                            label="Repos"
                            value={chosenRepos.length > 0 ? chosenRepos.join(', ') : 'none'}
                        >
                            {(repositories.data?.repositories ?? []).map((one) => {
                                const on = chosenRepos.includes(one.key);
                                return (
                                    <DropdownMenuItem
                                        key={one.id}
                                        onSelect={(event) => {
                                            event.preventDefault();
                                            setRepos(
                                                on
                                                    ? chosenRepos.filter((key) => key !== one.key)
                                                    : [...chosenRepos, one.key],
                                            );
                                        }}
                                    >
                                        <Check
                                            aria-hidden="true"
                                            className={cx('size-4', !on && 'invisible')}
                                        />
                                        {one.key}
                                    </DropdownMenuItem>
                                );
                            })}
                        </Selector>
                        <Dot />
                        <Selector
                            icon={<Monitor className="size-4" />}
                            label="Worker"
                            value={worker?.name ?? 'none online'}
                        >
                            <DropdownMenuRadioGroup
                                value={worker?.id ?? ''}
                                onValueChange={setWorkerId}
                            >
                                {online.map((one) => (
                                    <DropdownMenuRadioItem key={one.id} value={one.id}>
                                        {one.name}
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </Selector>
                        <Dot />
                        <Selector
                            icon={<SlidersHorizontal className="size-4" />}
                            label="Mode"
                            value={MODES.find(({ value }) => value === mode)?.label ?? ''}
                        >
                            <DropdownMenuRadioGroup
                                value={mode}
                                onValueChange={(value) => setMode(value as ConductorMode)}
                            >
                                {MODES.map((one) => (
                                    <DropdownMenuRadioItem key={one.value} value={one.value}>
                                        <span className="flex flex-col">
                                            <span>{one.label}</span>
                                            <span className="text-small text-muted-foreground">
                                                {one.hint}
                                            </span>
                                        </span>
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </Selector>
                    </div>
                    {project !== undefined ? (
                        <p className="mt-5 flex flex-wrap items-center justify-center gap-1.5 text-body text-muted-foreground">
                            <Ticket aria-hidden="true" className="size-4 text-ok" />
                            Start opens ticket
                            <span className="font-semibold text-foreground">{nextKey}</span>
                            in {project.name} on branch
                            <span className="font-mono text-mono">landed/{project.key}-…</span>
                            and continues here.
                        </p>
                    ) : null}
                    <section
                        aria-labelledby={`${goalId}-recent`}
                        className="mt-14 w-full max-w-[42rem]"
                    >
                        <div className="flex items-baseline justify-between border-b border-line pb-2">
                            <h2
                                id={`${goalId}-recent`}
                                className="text-caption font-semibold tracking-[0.08em] text-muted-foreground uppercase"
                            >
                                Recent sessions
                            </h2>
                            <span className="text-body text-link">
                                {recent.length} session{recent.length === 1 ? '' : 's'}
                            </span>
                        </div>
                        {recent.length === 0 ? (
                            <p className="py-6 text-center text-body text-muted-foreground">
                                No sessions yet. Your first one starts above.
                            </p>
                        ) : (
                            <ul className="divide-y divide-line">
                                {recent.slice(0, 8).map((one) => {
                                    const { tone } = pillOf(one.status, one.waitingOn);
                                    return (
                                        <li key={one.id}>
                                            <Link
                                                to="/conductor/$key"
                                                params={{ key: one.ticketKey }}
                                                className="flex items-center gap-3 py-3.5 text-foreground no-underline hover:bg-muted-bg/50"
                                            >
                                                <span
                                                    aria-hidden="true"
                                                    className={cx(
                                                        'size-2 shrink-0 rounded-full',
                                                        DOT_CLASS[tone],
                                                    )}
                                                />
                                                <span className="max-w-[40%] min-w-0 shrink-0 truncate text-body-lg font-medium">
                                                    {one.title}
                                                </span>
                                                <span className="shrink-0 font-mono text-mono-sm text-faint">
                                                    {one.ticketKey}
                                                </span>
                                                <span className="min-w-0 flex-1 truncate text-body text-muted-foreground">
                                                    {one.line}
                                                </span>
                                                <span className="w-14 shrink-0 text-end text-body tabular-nums">
                                                    {usd(one.costUsd)}
                                                </span>
                                                <span className="w-24 shrink-0 text-end text-body text-faint">
                                                    {chatTimeAgo(one.updatedAt, navigator.language)}
                                                </span>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>
                    <p className="mt-16 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-small text-faint">
                        <span className="flex items-center gap-1">
                            <Kbd>⌘</Kbd>
                            <Kbd>K</Kbd> commands
                        </span>
                        <span className="flex items-center gap-1">
                            <Kbd>Esc</Kbd> back to Landed
                        </span>
                        <span>
                            Limits and defaults per ticket type: Project settings → Ticket types
                        </span>
                    </p>
                </div>
            </main>
        </ConductorChrome>
    );
}

const designName = (url: string): string => {
    const name = /figma\.com\/(?:file|design)\/[^/]+\/([^?#]+)/i.exec(url)?.[1] ?? 'design';
    return decodeURIComponent(name).replace(/[-_]/g, ' ');
};

function Chip({
    icon,
    children,
    onRemove,
}: {
    readonly icon: ReactNode;
    readonly children: ReactNode;
    readonly onRemove: () => void;
}) {
    return (
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-2 bg-background ps-3 pe-1.5 text-body">
            <span aria-hidden="true" className="text-muted-foreground">
                {icon}
            </span>
            {children}
            <button
                type="button"
                aria-label="Remove"
                onClick={onRemove}
                className="ms-0.5 inline-flex size-5 items-center justify-center rounded-full text-faint hover:bg-muted-bg"
            >
                <X aria-hidden="true" className="size-3" />
            </button>
        </span>
    );
}

function Dot() {
    return (
        <span aria-hidden="true" className="text-faint">
            ·
        </span>
    );
}

function Selector({
    icon,
    label,
    value,
    children,
}: {
    readonly icon: ReactNode;
    readonly label: string;
    readonly value: string;
    readonly children: ReactNode;
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center gap-1.5 rounded-ctl px-1 py-0.5 hover:bg-muted-bg focus-visible:shadow-focus focus-visible:outline-none">
                <span aria-hidden="true">{icon}</span>
                {label}
                <span className="border-b border-dashed border-control font-medium text-foreground">
                    {value}
                </span>
                <ChevronDown aria-hidden="true" className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">{children}</DropdownMenuContent>
        </DropdownMenu>
    );
}
