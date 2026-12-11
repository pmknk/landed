import { useQuery } from '@tanstack/react-query';
import { TicketErrorCode, type Pipeline, type TicketDetail } from '@landed/contracts';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { PipelineIcon, pipelineQueries } from '@landed/web-pipeline';
import { ApiError, useAnnounce, useApiClient } from '@landed/web-shell';
import { ChevronDown, Workflow } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { useRunPipeline } from '../api/start-ticket.mutation';

export interface RunPipelineButtonProps {
    readonly workspaceId: string;
    readonly ticket: TicketDetail;
    /** A line at the top of the menu, e.g. that its sub-tickets are not done yet. */
    readonly note?: ReactNode;
}

const REFUSALS: readonly string[] = [
    TicketErrorCode.enum.PipelineNotReady,
    TicketErrorCode.enum.UnknownPipeline,
    TicketErrorCode.enum.TicketNotFinished,
];

/**
 * "Run pipeline ▾" on a ticket that does not run: a menu of the project's pipelines with their
 * descriptions; a choice asks to confirm, then runs that pipeline from When on the same branch
 * and worktrees, as a new run. The runs so far stay on the page.
 */
export function RunPipelineButton({ workspaceId, ticket, note }: RunPipelineButtonProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const list = useQuery(pipelineQueries.list(api, workspaceId, ticket.projectId));
    const run = useRunPipeline(workspaceId, ticket.projectId, ticket.number);
    const [chosen, setChosen] = useState<Pipeline | null>(null);
    const picked = useRef<Pipeline | null>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const draft = ticket.status === 'draft';
    const pipelines = list.data?.pipelines ?? [];
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button ref={triggerRef} type="button" variant="secondary">
                        <Workflow aria-hidden="true" />
                        {t('runPipeline.button')}
                        <ChevronDown aria-hidden="true" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    align="end"
                    className="w-80"
                    onCloseAutoFocus={(event) => {
                        const next = picked.current;
                        if (next === null) return;
                        picked.current = null;
                        event.preventDefault();
                        triggerRef.current?.focus();
                        setChosen(next);
                    }}
                >
                    <DropdownMenuLabel>{t('runPipeline.menuLabel')}</DropdownMenuLabel>
                    {note && (
                        <p className="mx-2 mb-1 rounded-ctl border border-warn-line bg-warn-bg px-2 py-1.5 text-small text-warn-text">
                            {note}
                        </p>
                    )}
                    <DropdownMenuSeparator />
                    {list.isPending && (
                        <p className="px-2 py-1.5 text-small text-muted-foreground">
                            {t('runPipeline.loading')}
                        </p>
                    )}
                    {pipelines.map((pipeline) => (
                        <DropdownMenuItem
                            key={pipeline.id}
                            className="items-start py-2"
                            onSelect={() => {
                                picked.current = pipeline;
                            }}
                        >
                            <PipelineIcon pipeline={pipeline} size="sm" />
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="flex items-center gap-2 font-medium">
                                    {pipeline.name}
                                    {pipeline.id === ticket.pipelineId && (
                                        <span className="text-small font-normal text-muted-foreground">
                                            {t('runPipeline.current')}
                                        </span>
                                    )}
                                </span>
                                {pipeline.description !== '' && (
                                    <span className="text-small text-muted-foreground">
                                        {pipeline.description}
                                    </span>
                                )}
                            </span>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <AlertDialog
                open={chosen !== null}
                onOpenChange={(open) => {
                    if (!open) setChosen(null);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('runPipeline.title', {
                                pipeline: chosen?.name ?? '',
                                key: ticket.key,
                            })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {draft
                                ? t('runPipeline.textDraft', { pipeline: chosen?.name ?? '' })
                                : t('runPipeline.text', {
                                      run: ticket.runNumber + 1,
                                      branch: ticket.branch,
                                  })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            loading={run.isPending}
                            onClick={(event) => {
                                event.preventDefault();
                                if (chosen === null) return;
                                const name = chosen.name;
                                void run.mutateAsync(chosen.id).then(
                                    (started) => {
                                        announce(
                                            t('runPipeline.started', {
                                                key: ticket.key,
                                                pipeline: name,
                                                run: started.runNumber,
                                            }),
                                            { snackbar: 'ok' },
                                        );
                                        setChosen(null);
                                    },
                                    (error: unknown) => {
                                        const code =
                                            error instanceof ApiError ? error.code : undefined;
                                        announce(
                                            code !== undefined && REFUSALS.includes(code)
                                                ? t(`runPipeline.refused.${code}`)
                                                : t('actions.failed'),
                                            { snackbar: 'err' },
                                        );
                                        setChosen(null);
                                    },
                                );
                            }}
                        >
                            {t('runPipeline.confirm', { pipeline: chosen?.name ?? '' })}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
