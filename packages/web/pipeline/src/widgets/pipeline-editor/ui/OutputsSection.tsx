import {
    MAX_PIPELINE_LIST_LENGTH,
    MAX_PIPELINE_LOOPS,
    PERSON_NOTE_FIELD,
    PipelineNodeKind,
    type NodeOutput,
    type PipelineGraph,
    type PipelineNode,
    type PipelineOutput,
    type ReturnMode,
} from '@landed/contracts';
import {
    Button,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { ArrowRight, Plus, X } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { fieldNameOf, keyOf, uniqueKey } from '../model/editor-state';
import type { InspectorProblem } from '../model/problem-fields';
import { useNodeLabel } from '../model/useNodeLabel';
import { FieldProblem } from './FieldProblem';

/** The "goes to" value for an output no wire leaves: the ticket stops there. */
const STOPS = '__stops';

const TONE_DOT = {
    output: 'bg-[var(--wire-output)]',
    passed: 'bg-[var(--wire-passed)]',
    failed: 'bg-[var(--wire-failed)]',
} as const;

export interface OutputsSectionProps {
    readonly node: PipelineNode;
    readonly graph: PipelineGraph;
    /** The block's outputs, built-in ones included, in port order. */
    readonly outputs: readonly NodeOutput[];
    readonly loops: ReadonlySet<string>;
    readonly readOnly: boolean;
    readonly onWire: (output: string, target: string | null) => void;
    readonly onLoopMax: (edgeId: string, maxLoops: number | null) => void;
    readonly onReturnMode: (edgeId: string, mode: ReturnMode) => void;
    /** Problems with the outputs: those with an output outline its card and show in it. */
    readonly problems?: readonly InspectorProblem[];
    /** Set for an agent or a person block, whose outputs are its own to edit. */
    readonly onOutputs?: (
        outputs: readonly PipelineOutput[],
        renamed?: ReadonlyMap<string, string>,
    ) => void;
}

/**
 * Outputs: each with its fields and where it goes ("goes to" a block, or "Stops the ticket"),
 * and for a wire that goes back, its "max". An agent's or a person's outputs are edited here:
 * label, fields, add and remove; a library block's come from the library.
 */
export function OutputsSection({
    node,
    graph,
    outputs,
    loops,
    readOnly,
    onWire,
    onLoopMax,
    onReturnMode,
    onOutputs,
    problems = [],
}: OutputsSectionProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const own =
        node.kind === PipelineNodeKind.enum.agent || node.kind === PipelineNodeKind.enum.person
            ? node.outputs
            : null;
    const editable = own !== null && onOutputs !== undefined && !readOnly;

    const change = (index: number, output: PipelineOutput) => {
        if (own === null || onOutputs === undefined) return;
        const next = own.map((one, at) => (at === index ? output : one));
        const before = own[index];
        const renamed = new Map<string, string>();
        if (before && before.key !== output.key) renamed.set(before.key, output.key);
        onOutputs(next, renamed);
    };

    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h3 id={headingId} className="text-[0.8125rem] font-semibold">
                {t('inspector.outputs')}
            </h3>
            {node.kind === PipelineNodeKind.enum.block && (
                <p className="text-small text-muted-foreground">{t('inspector.blockOutputs')}</p>
            )}
            {problems
                .filter(
                    ({ output }) =>
                        output === undefined || !outputs.some(({ key }) => key === output),
                )
                .map((problem, index) => (
                    <FieldProblem key={index} message={problem.message} />
                ))}
            <ul className="flex flex-col gap-2">
                {outputs.map((output, position) => {
                    const index = own?.findIndex(({ key }) => key === output.key) ?? -1;
                    const mine = own?.[index];
                    const outputProblems = problems.filter(({ output: key }) => key === output.key);
                    const goesTo = (
                        <GoesTo
                            node={node}
                            graph={graph}
                            output={output}
                            readOnly={readOnly}
                            onWire={onWire}
                        />
                    );
                    return (
                        <li
                            // An own output's key follows its label as it is typed.
                            key={editable ? position : output.key}
                            className={`overflow-hidden rounded-box border bg-background ${
                                outputProblems.length > 0 ? 'border-err' : 'border-line'
                            }`}
                        >
                            {editable && mine ? (
                                <OwnOutput
                                    output={mine}
                                    builtIn={output.fields.filter(
                                        (field) => !mine.fields.some(({ name }) => name === field),
                                    )}
                                    taken={new Set(own.map(({ key }) => key))}
                                    canRemove={own.length > 1}
                                    goesTo={goesTo}
                                    onChange={(next) => change(index, next)}
                                    onRemove={() => onOutputs(own.filter((_, at) => at !== index))}
                                />
                            ) : (
                                <OutputHeading output={output} goesTo={goesTo} />
                            )}
                            <LoopSettings
                                node={node}
                                graph={graph}
                                output={output}
                                loops={loops}
                                readOnly={readOnly}
                                onLoopMax={onLoopMax}
                                onReturnMode={onReturnMode}
                            />
                            {outputProblems.length > 0 && (
                                <div className="flex flex-col gap-1 border-t border-err-line bg-err-bg px-3 py-2">
                                    {outputProblems.map((problem, at) => (
                                        <FieldProblem key={at} message={problem.message} />
                                    ))}
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
            {editable && own.length < MAX_PIPELINE_LIST_LENGTH && (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start px-1 text-link"
                    onClick={() => {
                        const label = t('inspector.newOutput');
                        const key = uniqueKey(keyOf(label), new Set(own.map(({ key }) => key)));
                        onOutputs([...own, { key, label, fields: [] }]);
                    }}
                >
                    <Plus aria-hidden="true" className="size-3.5!" />
                    {t('inspector.addOutput')}
                </Button>
            )}
        </section>
    );
}

/** An input that reads as text until it is hovered or focused. */
const INLINE_INPUT =
    'border-transparent bg-transparent shadow-none hover:border-line focus-visible:bg-background';

/** The head of an output's card: its tone, its name, then where it goes. */
function CardHead({ children }: { readonly children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2">{children}</div>
    );
}

/** A built-in or library output: its tone, label and field names, then where it goes. */
function OutputHeading({
    output,
    goesTo,
}: {
    readonly output: NodeOutput;
    readonly goesTo: ReactNode;
}) {
    return (
        <CardHead>
            <span
                aria-hidden="true"
                className={`size-2 flex-none rounded-full ${TONE_DOT[output.tone]}`}
            />
            <span className="font-semibold">{output.label}</span>
            {output.fields.map((field) => (
                <span
                    key={field}
                    className="rounded-[4px] bg-muted-bg px-1.5 py-0.5 font-mono text-[0.6875rem] text-text-2"
                >
                    {field}
                </span>
            ))}
            <span className="flex-1" />
            {goesTo}
        </CardHead>
    );
}

/** An agent's or a person's output: its label (its key follows it), where it goes, its fields. */
function OwnOutput({
    output,
    builtIn,
    taken,
    canRemove,
    goesTo,
    onChange,
    onRemove,
}: {
    readonly output: PipelineOutput;
    /** The fields the block hands on itself, which no one fills in (a person's `note`). */
    readonly builtIn: readonly string[];
    readonly taken: ReadonlySet<string>;
    readonly canRemove: boolean;
    readonly goesTo: ReactNode;
    readonly onChange: (output: PipelineOutput) => void;
    readonly onRemove: () => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const labelId = useId();
    const others = new Set([...taken].filter((key) => key !== output.key));
    const setField = (index: number, patch: Partial<PipelineOutput['fields'][number]>) =>
        onChange({
            ...output,
            fields: output.fields.map((one, at) => (at === index ? { ...one, ...patch } : one)),
        });
    return (
        <>
            <CardHead>
                <span
                    aria-hidden="true"
                    className={`size-2 flex-none rounded-full ${TONE_DOT.output}`}
                />
                <label htmlFor={labelId} className="sr-only">
                    {t('inspector.outputLabel')}
                </label>
                <Input
                    id={labelId}
                    inputSize="sm"
                    value={output.label}
                    maxLength={40}
                    className={`-ms-1 w-auto min-w-24 flex-1 px-1.5 font-semibold ${INLINE_INPUT}`}
                    onChange={(event) => {
                        const label = event.target.value;
                        const key = label.trim() ? uniqueKey(keyOf(label), others) : output.key;
                        onChange({ ...output, label, key });
                    }}
                />
                {goesTo}
                {canRemove && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('inspector.removeOutput', { name: output.label })}
                        className="size-7 flex-none p-0 text-muted-foreground"
                        onClick={onRemove}
                    >
                        <X aria-hidden="true" />
                    </Button>
                )}
            </CardHead>
            <div className="flex flex-col gap-0.5 border-t border-line bg-surface px-3 py-2">
                {output.fields.length > 0 && (
                    <ul aria-label={t('inspector.fieldsOf', { name: output.label })}>
                        {output.fields.map((field, index) => (
                            <li
                                key={index}
                                className="group flex items-center gap-1 rounded-ctl hover:bg-background"
                            >
                                <Input
                                    inputSize="sm"
                                    aria-label={t('inspector.fieldName')}
                                    value={field.name}
                                    maxLength={40}
                                    spellCheck={false}
                                    className={`w-32 flex-none px-1.5 font-mono text-text-2 ${INLINE_INPUT}`}
                                    onChange={(event) =>
                                        setField(index, { name: fieldNameOf(event.target.value) })
                                    }
                                />
                                <Input
                                    inputSize="sm"
                                    aria-label={t('inspector.fieldDescription')}
                                    placeholder={t('inspector.fieldDescriptionPlaceholder')}
                                    value={field.description}
                                    maxLength={300}
                                    className={`px-1.5 ${INLINE_INPUT}`}
                                    onChange={(event) =>
                                        setField(index, { description: event.target.value })
                                    }
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    aria-label={t('inspector.removeField', { name: field.name })}
                                    className="size-7 flex-none p-0 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
                                    onClick={() =>
                                        onChange({
                                            ...output,
                                            fields: output.fields.filter((_, at) => at !== index),
                                        })
                                    }
                                >
                                    <X aria-hidden="true" />
                                </Button>
                            </li>
                        ))}
                    </ul>
                )}
                {builtIn.length > 0 && (
                    <ul
                        aria-label={t('inspector.builtInFieldsOf', { name: output.label })}
                        className="flex flex-wrap items-center gap-1.5 px-1.5 py-1"
                    >
                        {builtIn.map((field) => (
                            <li
                                key={field}
                                title={
                                    field === PERSON_NOTE_FIELD
                                        ? t('inspector.builtInNote')
                                        : t('inspector.builtInAnsweredBy')
                                }
                                className="inline-flex items-center gap-1.5 rounded-[4px] bg-muted-bg px-1.5 py-0.5 font-mono text-[0.6875rem] text-text-2"
                            >
                                {field}
                                <span className="font-sans text-faint">
                                    {t('inspector.builtIn')}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
                {output.fields.length < MAX_PIPELINE_LIST_LENGTH && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="self-start px-1.5 text-muted-foreground hover:text-foreground"
                        onClick={() => {
                            const names = new Set(output.fields.map(({ name }) => name));
                            const name = uniqueKey('field', names);
                            onChange({
                                ...output,
                                fields: [...output.fields, { name, description: '' }],
                            });
                        }}
                    >
                        <Plus aria-hidden="true" className="size-3.5!" />
                        {t('inspector.addField')}
                    </Button>
                )}
            </div>
        </>
    );
}

/** The wire that leaves a block's output, if one does. */
function edgeOf(graph: PipelineGraph, node: PipelineNode, output: NodeOutput) {
    return graph.edges.find((one) => one.source === node.id && one.sourceOutput === output.key);
}

/** "→ <block>": where the output goes, or "Stops the ticket". */
function GoesTo({
    node,
    graph,
    output,
    readOnly,
    onWire,
}: {
    readonly node: PipelineNode;
    readonly graph: PipelineGraph;
    readonly output: NodeOutput;
    readonly readOnly: boolean;
    readonly onWire: (output: string, target: string | null) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const labelOf = useNodeLabel(graph);
    const edge = edgeOf(graph, node, output);
    const targets = graph.nodes.filter(({ kind }) => kind !== PipelineNodeKind.enum.start);
    return (
        <div className="flex min-w-0 items-center gap-1.5">
            <ArrowRight aria-hidden="true" className="size-3.5 flex-none text-muted-foreground" />
            <Select
                value={edge?.target ?? STOPS}
                disabled={readOnly}
                onValueChange={(value) => onWire(output.key, value === STOPS ? null : value)}
            >
                <SelectTrigger
                    inputSize="sm"
                    aria-label={t('inspector.goesTo', { output: output.label })}
                    className={`w-auto min-w-36 max-w-60 ${edge ? '' : 'text-muted-foreground'}`}
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {targets.map((target) => (
                        <SelectItem key={target.id} value={target.id}>
                            {labelOf(target)}
                        </SelectItem>
                    ))}
                    <SelectSeparator />
                    <SelectItem value={STOPS}>{t('inspector.stops')}</SelectItem>
                </SelectContent>
            </Select>
        </div>
    );
}

/** For a wire that goes back: how many times at most, and (to an agent) how it comes back. */
function LoopSettings({
    node,
    graph,
    output,
    loops,
    readOnly,
    onLoopMax,
    onReturnMode,
}: {
    readonly node: PipelineNode;
    readonly graph: PipelineGraph;
    readonly output: NodeOutput;
    readonly loops: ReadonlySet<string>;
    readonly readOnly: boolean;
    readonly onLoopMax: (edgeId: string, maxLoops: number | null) => void;
    readonly onReturnMode: (edgeId: string, mode: ReturnMode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const maxId = useId();
    const modeName = useId();
    const edge = edgeOf(graph, node, output);
    if (edge === undefined || !loops.has(edge.id)) return null;
    const toAgent =
        graph.nodes.find(({ id }) => id === edge.target)?.kind === PipelineNodeKind.enum.agent;
    return (
        <div className="flex flex-col gap-2 border-t border-line px-3 py-2">
            <div className="flex items-center gap-2 text-small text-muted-foreground">
                <label htmlFor={maxId}>{t('inspector.goesBack')}</label>
                <Input
                    id={maxId}
                    inputSize="sm"
                    inputMode="numeric"
                    className="w-12 text-center"
                    value={edge.maxLoops ?? ''}
                    readOnly={readOnly}
                    aria-invalid={!edge.maxLoops}
                    onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, '');
                        const value = digits === '' ? null : Number(digits);
                        onLoopMax(
                            edge.id,
                            value === null ? null : Math.min(value, MAX_PIPELINE_LOOPS),
                        );
                    }}
                />
                <span>{t('inspector.times')}</span>
            </div>
            {toAgent && (
                <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
                    <legend className="mb-1 text-small text-muted-foreground">
                        {t('inspector.returnMode')}
                    </legend>
                    {(['fresh', 'resume'] as const).map((mode) => (
                        <label
                            key={mode}
                            className="flex cursor-pointer items-start gap-2 text-small has-disabled:cursor-default"
                        >
                            <input
                                type="radio"
                                name={modeName}
                                checked={edge.returnMode === mode}
                                disabled={readOnly && edge.returnMode !== mode}
                                onChange={() => onReturnMode(edge.id, mode)}
                                className="mt-0.5 size-3.5 flex-none accent-primary"
                            />
                            <span className="flex flex-col">
                                <span>{t(`inspector.returnModes.${mode}`)}</span>
                                <span className="text-muted-foreground">
                                    {t(`inspector.returnModes.${mode}Text`)}
                                </span>
                            </span>
                        </label>
                    ))}
                </fieldset>
            )}
        </div>
    );
}
