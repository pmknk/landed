import { AgentSettings, MAX_TEST_TASK_LENGTH } from '@landed/contracts';
import { Alert, AlertDescription, Button } from '@landed/design-system';
import { Play } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
}

/**
 * "Test run" of an agent: the project whose folder it works in (a throwaway worktree on its
 * own `landed/test-…` branch, or a temporary folder), the worker, a task, and what it costs at
 * most; then its log as it works, and its answer, milestones, cost and turns.
 */
export function AgentTestPanel({ workspaceId, agent }: AgentTestPanelProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const taskId = useId();
    const costId = useId();
    const [place, setPlace] = useState<TestPlace>({ workerId: null, projectId: null });
    const [task, setTask] = useState('');
    const test = useTestRun(workspaceId);
    const parsed = AgentSettings.safeParse(agent);
    const ready = parsed.success && place.workerId !== null && task.trim() !== '';

    return (
        <RailCard title={t('testRun.agentTitle')}>
            <TestTarget workspaceId={workspaceId} value={place} onChange={setPlace} withProject />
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
                {t('testRun.costNotice', {
                    cost: parsed.success ? parsed.data.maxSpendUsd.toFixed(2) : '—',
                })}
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
                        task: task.trim(),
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
