import type {
    TerminalSession,
    TerminalStart,
    TerminalTarget,
    WorkerRecentSession,
    WorkerTicketRun,
} from '@landed/contracts';
import {
    Button,
    Popover,
    PopoverContent,
    PopoverTrigger,
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { ApiError } from '@landed/web-shell';
import { History, Sparkles, SquareTerminal } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { relativeTime, useNow } from '../../../entities/worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { openFailureReason, useOpenTerminal } from '../api/open-terminal.mutation';

/** A repository with a folder on this worker. */
export interface LocatedRepository {
    readonly key: string;
    readonly folder: string;
}

const HOME = 'home';
const REPO = 'repo:';
const TICKET = 'ticket:';
/** The session select's value for Claude's own list (`claude --resume` with no id). */
const PICK = 'pick';

const START_ICON: Record<TerminalStart, ReactNode> = {
    claude: <Sparkles aria-hidden="true" className="size-3.5" />,
    shell: <SquareTerminal aria-hidden="true" className="size-3.5" />,
    resume: <History aria-hidden="true" className="size-3.5" />,
};

export interface NewTerminalPopoverProps {
    readonly workspaceId: string;
    readonly workerId: string;
    readonly repositories: readonly LocatedRepository[];
    /** The tickets this worker worked on lately, for their worktrees. */
    readonly tickets: readonly WorkerTicketRun[];
    readonly recentSessions: readonly WorkerRecentSession[];
    readonly onOpened: (session: TerminalSession) => void;
    /** The trigger button's look: the header's primary button or the empty panel's. */
    readonly trigger?: (label: string) => ReactNode;
}

/**
 * "New terminal": a popover with the folder (the repositories at their folders on this worker,
 * the tickets' worktrees, the home folder) and what to start with (Claude Code, the login shell,
 * or continuing a ticket step's Claude session). The button says what it will do.
 */
export function NewTerminalPopover({
    workspaceId,
    workerId,
    repositories,
    tickets,
    recentSessions,
    onOpened,
    trigger,
}: NewTerminalPopoverProps) {
    const { t, i18n } = useTranslation(WORKERS_NAMESPACE);
    const now = useNow(60_000);
    const folderId = useId();
    const sessionId = useId();
    const groupId = useId();
    const [open, setOpen] = useState(false);
    const [start, setStart] = useState<TerminalStart>('claude');
    const firstRepository = repositories[0];
    const [folder, setFolder] = useState<string>(
        firstRepository ? `${REPO}${firstRepository.folder}` : HOME,
    );
    const [resumeId, setResumeId] = useState<string>(recentSessions[0]?.sessionId ?? PICK);
    const openTerminal = useOpenTerminal(workspaceId, workerId);

    const targetOf = (value: string): TerminalTarget => {
        if (value.startsWith(REPO)) return { kind: 'repository', folder: value.slice(REPO.length) };
        if (value.startsWith(TICKET)) {
            const key = value.slice(TICKET.length);
            const ticket = tickets.find((candidate) => candidate.key === key);
            return { kind: 'ticket', ticketKey: key, repositoryKey: ticket?.repositoryKey ?? null };
        }
        return { kind: 'home' };
    };

    const pickSession = (value: string) => {
        setResumeId(value);
        const chosen = recentSessions.find((session) => session.sessionId === value);
        if (chosen && tickets.some(({ key }) => key === chosen.ticketKey)) {
            setFolder(`${TICKET}${chosen.ticketKey}`);
        }
    };

    const launch = () =>
        openTerminal.mutate(
            {
                target: targetOf(folder),
                start,
                resumeSessionId: start === 'resume' && resumeId !== PICK ? resumeId : null,
            },
            {
                onSuccess: (session) => {
                    setOpen(false);
                    onOpened(session);
                },
            },
        );

    const launchLabel =
        start === 'shell'
            ? t('terminal.popover.openShell')
            : start === 'resume'
              ? t('terminal.popover.continue')
              : t('terminal.popover.openClaude');

    const error = openTerminal.error;
    const errorText =
        error === null
            ? null
            : (() => {
                  const reason = openFailureReason(error);
                  if (reason) return t('terminal.openFailed', { reason });
                  if (error instanceof ApiError && error.code === 'TerminalUnavailable') {
                      return t('terminal.unavailable');
                  }
                  return t('terminal.openFailedGeneric');
              })();

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) openTerminal.reset();
            }}
        >
            <PopoverTrigger asChild>
                {trigger ? (
                    trigger(t('terminal.new'))
                ) : (
                    <Button type="button" className="font-medium">
                        <SquareTerminal aria-hidden="true" className="size-3.5!" />
                        {t('terminal.new')}
                    </Button>
                )}
            </PopoverTrigger>
            <PopoverContent
                aria-label={t('terminal.popover.label')}
                className="flex flex-col gap-3"
            >
                <div className="flex flex-col gap-1.5">
                    <label htmlFor={folderId} className="text-label font-medium">
                        {t('terminal.popover.folder')}
                    </label>
                    <Select value={folder} onValueChange={setFolder}>
                        <SelectTrigger id={folderId} className="font-mono text-[0.78rem]">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {repositories.length > 0 && (
                                <SelectGroup>
                                    <GroupLabel>
                                        {t('terminal.popover.groupRepositories')}
                                    </GroupLabel>
                                    {repositories.map((repository) => (
                                        <SelectItem
                                            key={repository.folder}
                                            value={`${REPO}${repository.folder}`}
                                        >
                                            <span className="font-mono">
                                                {repository.key} · {repository.folder}
                                            </span>
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            )}
                            {tickets.length > 0 && (
                                <SelectGroup>
                                    <GroupLabel>{t('terminal.popover.groupTickets')}</GroupLabel>
                                    {tickets.map((ticket) => (
                                        <SelectItem
                                            key={ticket.key}
                                            value={`${TICKET}${ticket.key}`}
                                        >
                                            {t('terminal.popover.ticketOption', {
                                                key: ticket.key,
                                                title: ticket.title,
                                            })}
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            )}
                            <SelectGroup>
                                <GroupLabel>{t('terminal.popover.groupOther')}</GroupLabel>
                                <SelectItem value={HOME}>{t('terminal.popover.home')}</SelectItem>
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                    <span className="text-small text-muted-foreground">
                        {t('terminal.popover.folderHint')}
                    </span>
                </div>
                <fieldset className="flex flex-col gap-1" aria-labelledby={groupId}>
                    <legend id={groupId} className="sr-only">
                        {t('terminal.popover.startWith')}
                    </legend>
                    {(['claude', 'shell', 'resume'] as const).map((choice) => (
                        <label
                            key={choice}
                            className="flex cursor-pointer items-start gap-2.5 rounded-[8px] border border-transparent p-2 has-checked:border-primary has-checked:bg-primary/8 has-focus-visible:ring-2 has-focus-visible:ring-primary"
                        >
                            <input
                                type="radio"
                                name={groupId}
                                value={choice}
                                checked={start === choice}
                                onChange={() => setStart(choice)}
                                className="sr-only"
                            />
                            <span
                                className={`flex size-6.5 flex-none items-center justify-center rounded-[7px] ${start === choice ? 'bg-primary text-primary-foreground' : 'bg-muted-bg text-text-2'}`}
                            >
                                {START_ICON[choice]}
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-[0.8125rem] font-semibold">
                                    {t(`terminal.popover.${choice}`)}
                                </span>
                                <span className="block text-small text-muted-foreground">
                                    {t(`terminal.popover.${choice}Text`)}
                                </span>
                            </span>
                        </label>
                    ))}
                </fieldset>
                {start === 'resume' && (
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={sessionId} className="text-label font-medium">
                            {t('terminal.popover.session')}
                        </label>
                        <Select value={resumeId} onValueChange={pickSession}>
                            <SelectTrigger id={sessionId}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {recentSessions.map((session) => (
                                    <SelectItem key={session.sessionId} value={session.sessionId}>
                                        {t('terminal.popover.sessionOption', {
                                            ticket: session.ticketKey,
                                            step: session.stepTitle,
                                            time: relativeTime(session.at, now, i18n.language),
                                        })}
                                    </SelectItem>
                                ))}
                                <SelectItem value={PICK}>
                                    {t('terminal.popover.pickSession')}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                )}
                {errorText && (
                    <p role="alert" className="text-small text-err-text">
                        {errorText}
                    </p>
                )}
                <div className="flex items-center gap-2">
                    <span className="flex-1 text-[0.71875rem] leading-4 text-muted-foreground">
                        {t('terminal.popover.runsAs')}
                    </span>
                    <Button
                        type="button"
                        className="font-medium"
                        loading={openTerminal.isPending}
                        onClick={launch}
                    >
                        {launchLabel}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}

function GroupLabel({ children }: { readonly children: string }) {
    return (
        <div className="px-2 pt-1.5 pb-1 text-[0.6875rem] font-medium text-muted-foreground">
            {children}
        </div>
    );
}
