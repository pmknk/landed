import { useQuery } from '@tanstack/react-query';
import {
    CreateTaskInput,
    MAX_TASK_LENGTH,
    TicketErrorCode,
    type TicketDetail,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Checkbox,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { HelpMeWrite } from '@landed/web-library';
import { projectQueries, repositoriesOf, repositoryQueries } from '@landed/web-projects';
import { ApiError, TranslatedMarkdownEditor, useAnnounce, useApiClient } from '@landed/web-shell';
import { Play } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { taskAgentsQuery, useCreateTask } from '../api/create-task.mutation';

export interface NewTaskDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once it is created and started. */
    readonly onCreated: (task: TicketDetail) => void;
}

/**
 * "New task": one agent of the library works on a task in a project, and asks in the Inbox
 * when it needs a person. With "Before it finishes", its answer waits in the Inbox to be
 * accepted or sent back with a comment. "Start task" starts it at once.
 */
export function NewTaskDialog({ workspaceId, open, onOpenChange, onCreated }: NewTaskDialogProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('cancel')} className="max-w-[40rem] gap-0 p-0">
                <DialogHeader className="gap-1.5 px-5 pt-5">
                    <DialogTitle className="text-h2">{t('newTask.title')}</DialogTitle>
                    <DialogDescription className="text-text-2">
                        {t('newTask.description')}
                    </DialogDescription>
                </DialogHeader>
                {open && (
                    <NewTaskForm
                        workspaceId={workspaceId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

type Failure = 'ProjectNeedsWorker' | 'AgentNotFound' | 'failed';

function NewTaskForm({
    workspaceId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly close: () => void;
    readonly onCreated: (task: TicketDetail) => void;
}) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const create = useCreateTask(workspaceId);
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const agents = useQuery(taskAgentsQuery(api, workspaceId));
    const catalog = useQuery(repositoryQueries.list(api, workspaceId));
    const projectId = useId();
    const agentId = useId();
    const [projectValue, setProject] = useState<string | undefined>(undefined);
    const [agentValue, setAgent] = useState<string | undefined>(undefined);
    const [task, setTask] = useState('');
    const [askBeforeFinish, setAskBeforeFinish] = useState(true);
    const [submitted, setSubmitted] = useState(false);
    const [failure, setFailure] = useState<Failure | null>(null);

    const projectList = projects.data?.projects ?? [];
    const agentList = agents.data?.agents ?? [];
    const project = projectValue ?? projectList[0]?.id;
    const chosen = projectList.find(({ id }) => id === project);
    const repos = repositoriesOf(chosen?.repositoryIds ?? [], catalog.data?.repositories);
    const agent = agentList.find(({ id }) => id === (agentValue ?? agentList[0]?.id));
    const taskError =
        submitted && task.trim() === ''
            ? t('newTask.taskRequired')
            : task.length > MAX_TASK_LENGTH
              ? t('newTask.taskTooLong')
              : undefined;

    async function submit(event: FormEvent): Promise<void> {
        event.preventDefault();
        setSubmitted(true);
        setFailure(null);
        const parsed = CreateTaskInput.safeParse({
            projectId: project,
            agentId: agent?.id,
            task,
            askBeforeFinish,
        });
        if (!parsed.success || create.isPending) return;
        try {
            const created = await create.mutateAsync(parsed.data);
            announce(t('newTask.started', { key: created.key }), { snackbar: 'ok' });
            close();
            onCreated(created);
        } catch (error) {
            if (
                error instanceof ApiError &&
                error.code === TicketErrorCode.enum.ProjectNeedsWorker
            ) {
                setFailure('ProjectNeedsWorker');
            } else if (error instanceof ApiError && error.status === 404) {
                setFailure('AgentNotFound');
            } else setFailure('failed');
        }
    }

    return (
        <form noValidate onSubmit={(event) => void submit(event)}>
            <DialogBody className="flex flex-col gap-4 px-5 py-[1.125rem]">
                {failure && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>{t(`newTask.errors.${failure}`)}</AlertDescription>
                    </Alert>
                )}
                <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={projectId} className="font-medium">
                            {t('newTask.project')}
                        </label>
                        <Select value={project} onValueChange={setProject}>
                            <SelectTrigger id={projectId}>
                                <SelectValue placeholder={t('newTask.pickProject')} />
                            </SelectTrigger>
                            <SelectContent>
                                {projectList.map((one) => (
                                    <SelectItem key={one.id} value={one.id}>
                                        {one.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={agentId} className="font-medium">
                            {t('newTask.agent')}
                        </label>
                        <Select value={agent?.id} onValueChange={setAgent}>
                            <SelectTrigger id={agentId}>
                                <SelectValue placeholder={t('newTask.pickAgent')} />
                            </SelectTrigger>
                            <SelectContent>
                                {agentList.map((one) => (
                                    <SelectItem key={one.id} value={one.id}>
                                        {t('newTask.agentOption', {
                                            name: one.name,
                                            model: t(`newTask.model.${one.model}`),
                                            access: t(`newTask.access.${one.filesAccess}`),
                                        })}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                {projects.isSuccess && projectList.length === 0 && (
                    <p className="text-small text-muted-foreground">{t('newTask.noProjects')}</p>
                )}
                {agents.isSuccess && agentList.length === 0 && (
                    <p className="text-small text-muted-foreground">{t('newTask.noAgents')}</p>
                )}
                <Field
                    label={t('newTask.task')}
                    error={taskError}
                    labelAction={
                        <HelpMeWrite
                            workspaceId={workspaceId}
                            projectId={chosen?.id ?? null}
                            preferredWorkerId={repos[0]?.locations[0]?.workerId ?? null}
                            canReadCode={repos.length > 0}
                            field="taskText"
                            fieldLabel={t('newTask.task')}
                            getValue={() => task}
                            getContext={() =>
                                [
                                    { label: 'Project', value: chosen?.name ?? '' },
                                    {
                                        label: 'Repositories',
                                        value: repos.map(({ key }) => key).join(', '),
                                    },
                                    { label: 'Agent', value: agent?.name ?? '' },
                                    { label: 'Agent description', value: agent?.description ?? '' },
                                ].filter(({ value }) => value !== '')
                            }
                            onApply={setTask}
                        />
                    }
                >
                    <TranslatedMarkdownEditor
                        kind="task-text"
                        fieldLabel={t('newTask.task')}
                        rows={5}
                        value={task}
                        placeholder={t('newTask.taskPlaceholder')}
                        className="font-sans"
                        onValueChange={setTask}
                    />
                </Field>
                <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
                    <legend className="mb-2 font-medium">{t('newTask.askMe')}</legend>
                    <Checkbox
                        label={t('newTask.whenUnsure')}
                        description={t('newTask.whenUnsureText')}
                        checked
                        disabled
                    />
                    <Checkbox
                        label={t('newTask.beforeFinish')}
                        description={t('newTask.beforeFinishText')}
                        checked={askBeforeFinish}
                        onChange={(event) => setAskBeforeFinish(event.target.checked)}
                    />
                </fieldset>
            </DialogBody>
            <DialogFooter className="flex-wrap items-center gap-3 border-t border-line px-5 py-3.5 sm:justify-between">
                <p className="text-small text-muted-foreground">
                    {agent
                        ? t('newTask.limits', {
                              turns:
                                  agent.maxTurns === null
                                      ? t('newTask.noLimit')
                                      : String(agent.maxTurns),
                              cost:
                                  agent.maxSpendUsd === null
                                      ? t('newTask.noLimit')
                                      : `$${agent.maxSpendUsd.toFixed(2)}`,
                          })
                        : ''}
                </p>
                <div className="flex gap-2">
                    <Button type="button" variant="secondary" onClick={close}>
                        {t('cancel')}
                    </Button>
                    <Button
                        type="submit"
                        loading={create.isPending}
                        loadingLabel={t('newTask.starting')}
                        disabled={project === undefined || agent === undefined}
                    >
                        <Play aria-hidden="true" />
                        {t('newTask.start')}
                    </Button>
                </div>
            </DialogFooter>
        </form>
    );
}
