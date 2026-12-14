import { useQuery } from '@tanstack/react-query';
import {
    AgentSettings,
    MAX_TEST_TASK_LENGTH,
    testRunLimitsOf,
    type Repository,
} from '@landed/contracts';
import { Alert, AlertDescription, Button, Checkbox } from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { Play } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { testRunQueries } from '../api/test-run.queries';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RailCard } from '../../../shared/ui/RailCard';
import { TEXTAREA } from '../../../shared/ui/text-styles';
import { useTestRun } from '../model/useTestRun';
import { TestRunOutcome } from './TestRunOutcome';
import { TestTarget, type TestPlace } from './TestTarget';

export interface AgentTestPanelProps {
    readonly workspaceId: string;
    /** The agent as the editor holds it now; a draft the schema refuses cannot run. */
    readonly agent: unknown;
    /** Only this worker may run it (an agent of that machine's `~/.claude`). */
    readonly onlyWorkerId?: string;
    /** The panel's title; "Test run" by default. */
    readonly title?: string;
}

/**
 * "Test run" of an agent: the project whose repositories it works in (a throwaway worktree of
 * each on its own `landed/test-…` branch, or a temporary folder when it has none), which of
 * them (the project's, or the ones ticked), the worker, a task, and what it costs at most; then its log as it works, and
 * its answer, milestones, cost and turns.
 */
export function AgentTestPanel({ workspaceId, agent, onlyWorkerId, title }: AgentTestPanelProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const taskId = useId();
    const costId = useId();
    const [place, setPlace] = useState<TestPlace>({ workerId: null, projectId: null });
    const [task, setTask] = useState('');
    // The repositories ticked; null is all of them.
    const [chosen, setChosen] = useState<readonly string[] | null>(null);
    const api = useApiClient();
    const projects = useQuery(testRunQueries.projects(api, workspaceId));
    const catalog = useQuery(testRunQueries.repositories(api, workspaceId));
    const project = projects.data?.projects.find(({ id }) => id === place.projectId);
    const repositories = (project?.repositoryIds ?? []).flatMap((id) => {
        const repository = catalog.data?.repositories.find((candidate) => candidate.id === id);
        return repository === undefined ? [] : [repository];
    });
    const test = useTestRun(workspaceId);
    const parsed = AgentSettings.safeParse(agent);
    const ready = parsed.success && place.workerId !== null && task.trim() !== '';
    // "No limit" on turns or spend runs a test with the safety cap, which the note says.
    const limits = parsed.success ? testRunLimitsOf(parsed.data) : null;
    const capped =
        parsed.success && (parsed.data.maxTurns === null || parsed.data.maxSpendUsd === null);

    return (
        <RailCard title={title ?? t('testRun.agentTitle')}>
            <TestTarget
                workspaceId={workspaceId}
                value={place}
                onChange={(next) => {
                    if (next.projectId !== place.projectId) setChosen(null);
                    setPlace(next);
                }}
                withProject
                {...(onlyWorkerId === undefined ? {} : { onlyWorkerId })}
            />
            {project !== undefined && repositories.length === 0 && (
                <p className="text-small text-muted-foreground">{t('testRun.noRepositories')}</p>
            )}
            {repositories.length > 0 && (
                <TestRepositories
                    repositories={repositories}
                    workerId={place.workerId}
                    chosen={chosen}
                    onChange={setChosen}
                />
            )}
            <label htmlFor={taskId} className="text-small font-medium">
                {t('testRun.task')}
            </label>
            <textarea
                id={taskId}
                rows={3}
                value={task}
                maxLength={MAX_TEST_TASK_LENGTH}
                placeholder={t('testRun.taskPlaceholder')}
                aria-describedby={costId}
                className={TEXTAREA}
                onChange={(event) => setTask(event.target.value)}
            />
            <p id={costId} className="text-small text-muted-foreground">
                {limits === null
                    ? t('testRun.costNotice', { cost: '—' })
                    : capped
                      ? t('testRun.costNoticeCap', {
                            turns: limits.maxTurns,
                            cost: (limits.maxSpendUsd ?? 0).toFixed(2),
                        })
                      : t('testRun.costNotice', { cost: (limits.maxSpendUsd ?? 0).toFixed(2) })}
            </p>
            <Button
                type="button"
                variant="secondary"
                className="self-start"
                disabled={!ready || test.running}
                loading={test.running}
                loadingLabel={t('testRun.running')}
                onClick={() => {
                    if (!parsed.success || place.workerId === null) return;
                    test.start({
                        kind: 'agent',
                        workerId: place.workerId,
                        projectId: place.projectId,
                        agent: parsed.data,
                        repositories:
                            place.projectId === null || chosen === null ? null : [...chosen],
                        task: task.trim(),
                        tests: null,
                    });
                }}
            >
                <Play aria-hidden="true" className="size-3.5!" />
                {t('testRun.runOnWorker')}
            </Button>
            {!parsed.success && (
                <p className="text-small text-muted-foreground">{t('testRun.fixFirst')}</p>
            )}
            {test.failure !== null && (
                <Alert variant="err">
                    <AlertDescription>{t(`testRun.startFailed.${test.failure}`)}</AlertDescription>
                </Alert>
            )}
            {test.run && (
                <TestRunOutcome
                    run={test.run}
                    outputLabel={(key) => (key === 'done' ? t('testRun.done') : key)}
                />
            )}
        </RailCard>
    );
}

/**
 * Which of the project's repositories a test works in: the project's (null), or the ones
 * ticked. One with no folder on the worker picked says so.
 */
function TestRepositories({
    repositories,
    workerId,
    chosen,
    onChange,
}: {
    readonly repositories: readonly Repository[];
    readonly workerId: string | null;
    readonly chosen: readonly string[] | null;
    readonly onChange: (chosen: readonly string[] | null) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const legendId = useId();
    const keys = repositories.map(({ key }) => key);
    const ticked = chosen ?? keys;
    return (
        <fieldset aria-labelledby={legendId} className="flex flex-col gap-1">
            <legend id={legendId} className="text-small font-medium">
                {t('testRun.repositories')}
            </legend>
            <ul className="flex flex-wrap gap-x-3">
                {repositories.map((repository) => (
                    <li key={repository.key}>
                        <Checkbox
                            label={
                                <span className="font-mono">
                                    {workerId === null ||
                                    repository.locations.some(
                                        (location) => location.workerId === workerId,
                                    )
                                        ? repository.key
                                        : t('testRun.notOnWorker', { key: repository.key })}
                                </span>
                            }
                            checked={ticked.includes(repository.key)}
                            disabled={ticked.length === 1 && ticked[0] === repository.key}
                            onChange={(event) => {
                                const on = event.target.checked;
                                const next = keys.filter((key) =>
                                    key === repository.key ? on : ticked.includes(key),
                                );
                                onChange(next.length === keys.length ? null : next);
                            }}
                        />
                    </li>
                ))}
            </ul>
            <p className="text-small text-muted-foreground">
                {chosen === null ? `${t('testRun.allRepositories')}. ` : ''}
                {t('testRun.repositoriesText')}
            </p>
        </fieldset>
    );
}
