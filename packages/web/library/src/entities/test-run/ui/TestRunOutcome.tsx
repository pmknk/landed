import { isTestRunOver, type TestRun } from '@landed/contracts';
import { Badge, Spinner } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** A value as the outcome shows it: text as it is, anything else as JSON. */
const shown = (value: unknown): string =>
    typeof value === 'string' ? value : JSON.stringify(value);

export interface TestRunOutcomeProps {
    readonly run: TestRun;
    /** The label of the output it finished with. */
    readonly outputLabel?: (key: string) => string;
    /** Whether to show the data's fields (not for skill picks and tool lists). */
    readonly showData?: boolean;
}

/**
 * Where a test run is: queued or running with its status line, then the output it finished
 * with, how long it took, its fields, cost and turns, what went wrong; and its log.
 */
export function TestRunOutcome({ run, outputLabel, showData = true }: TestRunOutcomeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const over = isTestRunOver(run.state);
    const failed = run.state !== 'finished' || run.output === 'failed';
    const data = run.data === null ? [] : Object.entries(run.data);
    return (
        <div className="flex min-w-0 flex-col gap-2" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2 text-small">
                {!over ? (
                    <>
                        <Spinner className="size-3.5" />
                        <span className="text-muted-foreground">
                            {run.statusLine ?? t(`testRun.state.${run.state}`)}
                        </span>
                    </>
                ) : (
                    <>
                        <Badge variant={failed ? 'err' : 'ok'}>
                            {run.state === 'finished' && run.output !== null
                                ? (outputLabel?.(run.output) ?? run.output)
                                : t(`testRun.state.${run.state}`)}
                        </Badge>
                        {run.durationMs !== null && (
                            <span className="text-muted-foreground">
                                {t('testRun.duration', { ms: run.durationMs })}
                            </span>
                        )}
                        {run.costUsd !== null && (
                            <span className="text-muted-foreground">
                                {t('testRun.cost', { cost: run.costUsd.toFixed(2) })}
                            </span>
                        )}
                        {run.turns !== null && (
                            <span className="text-muted-foreground">
                                {t('testRun.turns', { count: run.turns })}
                            </span>
                        )}
                    </>
                )}
            </div>
            {run.error !== null && (
                <p className="text-small text-err-text [overflow-wrap:anywhere]">{run.error}</p>
            )}
            {showData && data.length > 0 && (
                <dl className="flex flex-col gap-1 font-mono text-mono-sm">
                    {data.map(([name, value]) => (
                        <div key={name} className="flex flex-wrap gap-x-1.5">
                            <dt className="flex-none font-semibold">{name}</dt>
                            <dd className="max-h-40 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap text-text-2 [overflow-wrap:anywhere]">
                                = {shown(value)}
                            </dd>
                        </div>
                    ))}
                </dl>
            )}
            {run.events.length > 0 && (
                <ul className="flex flex-col gap-1 text-small">
                    {run.events.map((event, index) => (
                        <li key={index} className="text-text-2">
                            {event.type === 'milestone'
                                ? t('testRun.milestone', { label: event.label })
                                : event.type === 'checkFailed'
                                  ? t('testRun.checkFailed', { message: event.message })
                                  : event.type === 'skills'
                                    ? `${t('testRun.skills', {
                                          list:
                                              event.skills
                                                  .map(
                                                      ({
                                                          name,
                                                          repositoryKey,
                                                          branch,
                                                          worker,
                                                          missing,
                                                      }) =>
                                                          worker !== null
                                                              ? t(
                                                                    missing
                                                                        ? 'testRun.skillMachineMissing'
                                                                        : 'testRun.skillMachine',
                                                                    { name, worker },
                                                                )
                                                              : repositoryKey === null
                                                                ? t('testRun.skillLanded', { name })
                                                                : t(
                                                                      missing
                                                                          ? 'testRun.skillMissing'
                                                                          : 'testRun.skillRepo',
                                                                      {
                                                                          name,
                                                                          repository: repositoryKey,
                                                                          branch: branch ?? '',
                                                                      },
                                                                  ),
                                                  )
                                                  .join(', ') || t('testRun.skillsNone'),
                                      })}${event.repositorySkills ? ` ${t('testRun.repositorySkills')}` : ''}`
                                    : event.type === 'instructions'
                                      ? t('testRun.instructions', {
                                            list: event.instructions
                                                .map(({ name, repositoryKey, branch, missing }) =>
                                                    repositoryKey === null
                                                        ? t('testRun.instructionLanded', { name })
                                                        : t(
                                                              missing
                                                                  ? 'testRun.instructionMissing'
                                                                  : 'testRun.instructionRepo',
                                                              {
                                                                  name,
                                                                  repository: repositoryKey,
                                                                  branch: branch ?? '',
                                                              },
                                                          ),
                                                )
                                                .join(', '),
                                        })
                                      : event.type}
                        </li>
                    ))}
                </ul>
            )}
            {run.logTail.length > 0 && (
                <details open={!over} className="text-small">
                    <summary className="cursor-pointer text-muted-foreground">
                        {t('testRun.log', { count: run.logTail.length })}
                    </summary>
                    <pre className="mt-1.5 max-h-64 overflow-auto rounded-ctl bg-code-bg p-2.5 font-mono text-[0.6875rem] whitespace-pre-wrap text-code-text [overflow-wrap:anywhere]">
                        {run.logTail.join('\n')}
                    </pre>
                </details>
            )}
        </div>
    );
}
