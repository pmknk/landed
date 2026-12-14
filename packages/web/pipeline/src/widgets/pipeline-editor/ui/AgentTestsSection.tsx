import { useQuery } from '@tanstack/react-query';
import {
    DEFAULT_TEST_RUN_SETTINGS,
    PipelineNodeKind,
    TESTS_FAILED_OUTPUT,
    TestSelection,
    TestsAccess,
    type AgentNode,
    type AgentNodeTests,
    type PipelineGraph,
    type TestRunSettings,
} from '@landed/contracts';
import {
    Field,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Switch,
} from '@landed/design-system';
import { testQueries } from '@landed/web-library';
import { useApiClient } from '@landed/web-shell';
import { FlaskConical } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

/** The environment choice that asks a person when the step runs. */
const ASK = '__ask__';
/** No block to loop back to. */
const NONE = '__none__';

export interface AgentTestsSectionProps {
    readonly workspaceId: string;
    readonly node: AgentNode;
    readonly graph: PipelineGraph;
    readonly readOnly: boolean;
    readonly onChange: (update: (agent: AgentNode) => AgentNode) => void;
    /** Wires the block's output to a block (null: unwires it). */
    readonly onWire: (output: string, target: string | null) => void;
    readonly onLoopMax: (edgeId: string, maxLoops: number | null) => void;
}

const NO_TESTS: AgentNodeTests = { access: 'none', run: null, writes: false };

/** A limit typed in a number field: a positive number, or null for none. */
const limitOf = (text: string, integer: boolean): number | null => {
    const value = integer ? Number.parseInt(text, 10) : Number.parseFloat(text);
    return Number.isFinite(value) && value > 0 ? value : null;
};

/**
 * An agent block's tests (contracts `testing/test-tools.ts`): its permission — none, read (a
 * coder reads the tests that check it, never changes them), run (Run tests) or write (Write
 * tests) — and, for a block whose output comes from the results ("Run tests"), the environment
 * (or ask a person), which tests it picks, its limits and the block a failure loops back to with
 * its most loops (then a person decides).
 */
export function AgentTestsSection({
    workspaceId,
    node,
    graph,
    readOnly,
    onChange,
    onWire,
    onLoopMax,
}: AgentTestsSectionProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const api = useApiClient();
    const headingId = useId();
    const verdictId = useId();
    const verdictNoteId = useId();
    const tests = node.tests ?? NO_TESTS;
    const run = tests.run;
    const environments = useQuery({
        ...testQueries.environments(api, workspaceId),
        enabled: run !== null,
    });
    const setTests = (next: AgentNodeTests) => onChange((one) => ({ ...one, tests: next }));
    const setRun = (patch: Partial<TestRunSettings>) =>
        run !== null && setTests({ ...tests, run: { ...run, ...patch } });
    const failWire = graph.edges.find(
        (edge) => edge.source === node.id && edge.sourceOutput === TESTS_FAILED_OUTPUT,
    );
    const hasFailed = node.outputs.some(({ key }) => key === TESTS_FAILED_OUTPUT);
    const loopTargets = graph.nodes.filter(
        (other) => other.kind === PipelineNodeKind.enum.agent && other.id !== node.id,
    );
    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-3 rounded-box border border-indicator/60 px-3 py-3"
        >
            <h3 id={headingId} className="flex items-center gap-1.5 font-semibold">
                <FlaskConical aria-hidden="true" className="size-3.5 text-link" />
                {t('tests.heading')}
            </h3>
            <Field label={t('tests.access')} description={t(`tests.accessText.${tests.access}`)}>
                <Select
                    value={tests.access}
                    disabled={readOnly}
                    onValueChange={(value) => {
                        const access = TestsAccess.parse(value);
                        setTests({
                            access,
                            run: access === 'run' ? run : null,
                            writes: access === 'write',
                        });
                    }}
                >
                    <SelectTrigger>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {TestsAccess.options.map((access) => (
                            <SelectItem key={access} value={access}>
                                {t(`tests.accessName.${access}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </Field>
            {tests.access === 'run' && (
                <div className="flex items-start justify-between gap-3">
                    <span className="flex flex-col gap-0.5">
                        <label htmlFor={verdictId} className="font-medium">
                            {t('tests.verdict')}
                        </label>
                        <span id={verdictNoteId} className="text-small text-muted-foreground">
                            {t('tests.verdictText')}
                        </span>
                    </span>
                    <Switch
                        id={verdictId}
                        checked={run !== null}
                        disabled={readOnly}
                        aria-describedby={verdictNoteId}
                        onChange={(event) =>
                            setTests({
                                ...tests,
                                run: event.target.checked ? { ...DEFAULT_TEST_RUN_SETTINGS } : null,
                            })
                        }
                    />
                </div>
            )}
            {run !== null && (
                <>
                    <Field label={t('tests.environment')} description={t('tests.environmentText')}>
                        <Select
                            value={run.environment ?? ASK}
                            disabled={readOnly}
                            onValueChange={(value) =>
                                setRun({ environment: value === ASK ? null : value })
                            }
                        >
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={ASK}>{t('tests.ask')}</SelectItem>
                                {(environments.data?.environments ?? []).map((env) => (
                                    <SelectItem key={`${env.place}:${env.name}`} value={env.name}>
                                        {env.name}
                                        {env.place === 'landed' ? '' : ` (${env.place})`}
                                    </SelectItem>
                                ))}
                                {run.environment !== null &&
                                    !(environments.data?.environments ?? []).some(
                                        ({ name }) => name === run.environment,
                                    ) && (
                                        <SelectItem value={run.environment}>
                                            {run.environment}
                                        </SelectItem>
                                    )}
                            </SelectContent>
                        </Select>
                    </Field>
                    <Field label={t('tests.selection')}>
                        <Select
                            value={run.selection}
                            disabled={readOnly}
                            onValueChange={(value) =>
                                setRun({ selection: TestSelection.parse(value) })
                            }
                        >
                            <SelectTrigger>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {TestSelection.options.map((selection) => (
                                    <SelectItem key={selection} value={selection}>
                                        {t(`tests.selectionName.${selection}`)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                    {run.selection === 'tags' && (
                        <Field label={t('tests.tags')} description={t('tests.tagsText')}>
                            <Input
                                defaultValue={run.tags.join(', ')}
                                readOnly={readOnly}
                                placeholder="smoke, auth"
                                onBlur={(event) =>
                                    setRun({
                                        tags: event.target.value
                                            .split(',')
                                            .map((tag) => tag.trim())
                                            .filter((tag) => tag !== '')
                                            .slice(0, 20),
                                    })
                                }
                            />
                        </Field>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                        <Field label={t('tests.maxTests')}>
                            <Input
                                type="number"
                                min={1}
                                defaultValue={run.maxTests ?? ''}
                                readOnly={readOnly}
                                onBlur={(event) =>
                                    setRun({ maxTests: limitOf(event.target.value, true) })
                                }
                            />
                        </Field>
                        <Field label={t('tests.maxCost')}>
                            <Input
                                type="number"
                                min={0.01}
                                step={0.5}
                                defaultValue={run.maxCostUsd ?? ''}
                                readOnly={readOnly}
                                onBlur={(event) =>
                                    setRun({ maxCostUsd: limitOf(event.target.value, false) })
                                }
                            />
                        </Field>
                        <Field label={t('tests.maxMinutes')}>
                            <Input
                                type="number"
                                min={1}
                                defaultValue={run.maxMinutes ?? ''}
                                readOnly={readOnly}
                                onBlur={(event) =>
                                    setRun({ maxMinutes: limitOf(event.target.value, true) })
                                }
                            />
                        </Field>
                    </div>
                    {hasFailed && (
                        <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-2">
                            <Field label={t('tests.onFail')} description={t('tests.onFailText')}>
                                <Select
                                    value={failWire?.target ?? NONE}
                                    disabled={readOnly}
                                    onValueChange={(value) =>
                                        onWire(TESTS_FAILED_OUTPUT, value === NONE ? null : value)
                                    }
                                >
                                    <SelectTrigger>
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value={NONE}>{t('tests.noLoop')}</SelectItem>
                                        {loopTargets.map((target) => (
                                            <SelectItem key={target.id} value={target.id}>
                                                {target.kind === PipelineNodeKind.enum.agent
                                                    ? target.title
                                                    : target.id}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>
                            <Field label={t('tests.maxLoops')}>
                                <Input
                                    key={failWire?.id ?? 'none'}
                                    type="number"
                                    min={1}
                                    max={20}
                                    disabled={
                                        readOnly ||
                                        failWire === undefined ||
                                        failWire.maxLoops === null
                                    }
                                    defaultValue={failWire?.maxLoops ?? ''}
                                    onBlur={(event) => {
                                        const value = limitOf(event.target.value, true);
                                        if (failWire !== undefined && value !== null) {
                                            onLoopMax(failWire.id, Math.min(20, value));
                                        }
                                    }}
                                />
                            </Field>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
