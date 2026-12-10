import { MAX_SKILL_PICK_TASKS, SkillSettings } from '@landed/contracts';
import { Alert, AlertDescription, Badge, Button, Input } from '@landed/design-system';
import { Check, Play, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RailCard } from '../../../shared/ui/RailCard';
import { useTestRun } from '../model/useTestRun';
import { TestRunOutcome } from './TestRunOutcome';
import { TestTarget, type TestPlace } from './TestTarget';

export interface SkillPickPanelProps {
    readonly workspaceId: string;
    /** The skill as the editor holds it now. */
    readonly skill: unknown;
}

/**
 * "Will an agent pick it?": example tasks, each tried once on the worker with a small model,
 * a tiny budget and only the Skill tool; then, per task, whether the agent picked the skill.
 */
export function SkillPickPanel({ workspaceId, skill }: SkillPickPanelProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [place, setPlace] = useState<TestPlace>({ workerId: null, projectId: null });
    const [tasks, setTasks] = useState<string[]>([]);
    const [next, setNext] = useState('');
    const test = useTestRun(workspaceId);
    const parsed = SkillSettings.safeParse(skill);
    const picks = test.run?.picks ?? null;
    const all = [...tasks, ...(next.trim() === '' ? [] : [next.trim()])].slice(
        0,
        MAX_SKILL_PICK_TASKS,
    );

    const add = () => {
        if (next.trim() === '' || tasks.length >= MAX_SKILL_PICK_TASKS) return;
        setTasks((current) => [...current, next.trim()]);
        setNext('');
    };

    return (
        <RailCard title={t('skillPick.title')}>
            <p className="text-small text-muted-foreground">{t('skillPick.text')}</p>
            {tasks.length > 0 && (
                <ul className="flex flex-col gap-2">
                    {tasks.map((task, index) => {
                        const pick = picks?.find((one) => one.task === task);
                        return (
                            <li
                                key={`${task}-${index}`}
                                className="flex flex-col gap-1.5 rounded-box border border-line bg-background px-3 py-2"
                            >
                                <span className="flex items-start justify-between gap-2">
                                    <span className="min-w-0 [overflow-wrap:anywhere]">{task}</span>
                                    <button
                                        type="button"
                                        aria-label={t('skillPick.remove', { task })}
                                        className="flex-none rounded-ctl text-muted-foreground hover:text-foreground focus-visible:shadow-focus focus-visible:outline-none"
                                        onClick={() =>
                                            setTasks((current) =>
                                                current.filter((_, at) => at !== index),
                                            )
                                        }
                                    >
                                        <X aria-hidden="true" className="size-3.5" />
                                    </button>
                                </span>
                                {pick !== undefined && (
                                    <Badge
                                        variant={pick.picked ? 'ok' : 'neutral'}
                                        className="self-start"
                                    >
                                        {pick.picked && (
                                            <Check aria-hidden="true" className="size-3" />
                                        )}
                                        {pick.picked ? t('skillPick.picks') : t('skillPick.skips')}
                                    </Badge>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {tasks.length < MAX_SKILL_PICK_TASKS && (
                <Input
                    aria-label={t('skillPick.another')}
                    placeholder={t('skillPick.another')}
                    value={next}
                    autoComplete="off"
                    onChange={(event) => setNext(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            add();
                        }
                    }}
                />
            )}
            <TestTarget workspaceId={workspaceId} value={place} onChange={setPlace} />
            <Button
                type="button"
                variant="secondary"
                className="self-start"
                disabled={
                    !parsed.success || place.workerId === null || all.length === 0 || test.running
                }
                loading={test.running}
                loadingLabel={t('testRun.running')}
                onClick={() => {
                    if (!parsed.success || place.workerId === null) return;
                    if (next.trim() !== '') add();
                    test.start({
                        kind: 'skillPick',
                        workerId: place.workerId,
                        projectId: null,
                        skill: parsed.data,
                        tasks: all,
                    });
                }}
            >
                <Play aria-hidden="true" className="size-3.5!" />
                {t('skillPick.run')}
            </Button>
            <p className="text-small text-muted-foreground">{t('skillPick.note')}</p>
            {test.failure !== null && (
                <Alert variant="err">
                    <AlertDescription>{t(`testRun.startFailed.${test.failure}`)}</AlertDescription>
                </Alert>
            )}
            {test.run && (test.run.state !== 'finished' || picks === null) && (
                <TestRunOutcome run={test.run} showData={false} />
            )}
            {picks !== null && (
                <p className="text-small text-text-2" aria-live="polite">
                    {t('skillPick.summary', {
                        count: picks.filter(({ picked }) => picked).length,
                        total: picks.length,
                    })}
                </p>
            )}
        </RailCard>
    );
}
