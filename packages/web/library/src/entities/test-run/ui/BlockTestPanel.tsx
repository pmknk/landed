import { TestableBlock, type BlockInput } from '@landed/contracts';
import { Alert, AlertDescription, Button, Input } from '@landed/design-system';
import { Play } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { RailCard } from '../../../shared/ui/RailCard';
import { useTestRun } from '../model/useTestRun';
import { TestRunOutcome } from './TestRunOutcome';
import { TestTarget, type TestPlace } from './TestTarget';

export interface BlockTestPanelProps {
    readonly workspaceId: string;
    /** The block as the editor holds it now; a draft the schema refuses cannot run. */
    readonly block: unknown;
    readonly inputs: readonly BlockInput[];
    readonly outputLabel: (key: string) => string;
}

/**
 * "Test run" of an HTTP, script or MCP block: a value per input, the worker (online), "Run on
 * the worker", then the output it picked, how long it took, its fields and its log. It runs the
 * draft as it is, in a temporary folder, outside any ticket.
 */
export function BlockTestPanel({ workspaceId, block, inputs, outputLabel }: BlockTestPanelProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [place, setPlace] = useState<TestPlace>({ workerId: null, projectId: null });
    const [values, setValues] = useState<Record<string, string>>({});
    const test = useTestRun(workspaceId);
    const parsed = TestableBlock.safeParse(block);

    return (
        <RailCard title={t('block.testRun')}>
            <TestTarget workspaceId={workspaceId} value={place} onChange={setPlace} />
            {inputs.length > 0 && (
                <div className="flex flex-col gap-1.5">
                    {inputs.map((input) => (
                        <label key={input.name} className="flex items-center gap-2">
                            <span className="w-16 flex-none truncate font-mono text-mono-sm">
                                {input.name}
                            </span>
                            <Input
                                inputSize="sm"
                                value={values[input.name] ?? ''}
                                autoComplete="off"
                                spellCheck={false}
                                className="min-w-0 flex-1 font-mono"
                                onChange={(event) =>
                                    setValues((current) => ({
                                        ...current,
                                        [input.name]: event.target.value,
                                    }))
                                }
                            />
                        </label>
                    ))}
                </div>
            )}
            <Button
                type="button"
                variant="secondary"
                className="self-start"
                disabled={!parsed.success || place.workerId === null || test.running}
                loading={test.running}
                loadingLabel={t('testRun.running')}
                onClick={() => {
                    if (!parsed.success || place.workerId === null) return;
                    test.start({
                        kind: 'block',
                        workerId: place.workerId,
                        projectId: null,
                        block: parsed.data,
                        inputs: values,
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
            {test.run && <TestRunOutcome run={test.run} outputLabel={outputLabel} />}
        </RailCard>
    );
}
