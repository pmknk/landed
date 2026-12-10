import {
    MAX_PIPELINE_LIST_LENGTH,
    MAX_PIPELINE_LOOPS,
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
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { fieldNameOf, keyOf, uniqueKey } from '../model/editor-state';
import { useNodeLabel } from '../model/useNodeLabel';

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
            <ul className="flex flex-col gap-2">
                {outputs.map((output, position) => {
                    const index = own?.findIndex(({ key }) => key === output.key) ?? -1;
                    const mine = own?.[index];
                    return (
                        <li
                            // An own output's key follows its label as it is typed.
                            key={editable ? position : output.key}
                            className="flex flex-col gap-2 rounded-box border border-line p-2.5"
                        >
                            {editable && mine ? (
                                <OwnOutput
                                    output={mine}
                                    taken={new Set(own.map(({ key }) => key))}
                                    canRemove={own.length > 1}
                                    onChange={(next) => change(index, next)}
                                    onRemove={() => onOutputs(own.filter((_, at) => at !== index))}
                                />
                            ) : (
                                <OutputHeading output={output} />
                            )}
                            <GoesTo
                                node={node}
                                graph={graph}
                                output={output}
                                loops={loops}
                                readOnly={readOnly}
                                onWire={onWire}
                                onLoopMax={onLoopMax}
                                onReturnMode={onReturnMode}
                            />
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

/** A built-in or library output: its tone, label and field names. */
function OutputHeading({ output }: { readonly output: NodeOutput }) {
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <span aria-hidden="true" className={`size-2 rounded-full ${TONE_DOT[output.tone]}`} />
            <span className="font-semibold">{output.label}</span>
            <span className="flex-1" />
            {output.fields.map((field) => (
                <span
                    key={field}
                    className="rounded-[4px] bg-muted-bg px-1 font-mono text-[0.6875rem] text-text-2"
                >
                    {field}
                </span>
            ))}
        </div>
    );
}

/** An agent's or a person's output: its label (its key follows it) and its fields. */
function OwnOutput({
    output,
    taken,
    canRemove,
    onChange,
    onRemove,
}: {
    readonly output: PipelineOutput;
    readonly taken: ReadonlySet<string>;
    readonly canRemove: boolean;
    readonly onChange: (output: PipelineOutput) => void;
    readonly onRemove: () => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const labelId = useId();
    const others = new Set([...taken].filter((key) => key !== output.key));
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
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
                    className="font-semibold"
                    onChange={(event) => {
                        const label = event.target.value;
                        const key = label.trim() ? uniqueKey(keyOf(label), others) : output.key;
                        onChange({ ...output, label, key });
                    }}
                />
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
            </div>
            <ul
                aria-label={t('inspector.fieldsOf', { name: output.label })}
                className="flex flex-col gap-1.5"
            >
                {output.fields.map((field, index) => (
                    <li key={index} className="flex items-center gap-1.5">
                        <Input
                            inputSize="sm"
                            aria-label={t('inspector.fieldName')}
                            value={field.name}
                            maxLength={40}
                            spellCheck={false}
                            className="w-24 flex-none font-mono"
                            onChange={(event) =>
                                onChange({
                                    ...output,
                                    fields: output.fields.map((one, at) =>
                                        at === index
                                            ? { ...one, name: fieldNameOf(event.target.value) }
                                            : one,
                                    ),
                                })
                            }
                        />
                        <Input
                            inputSize="sm"
                            aria-label={t('inspector.fieldDescription')}
                            placeholder={t('inspector.fieldDescriptionPlaceholder')}
                            value={field.description}
                            maxLength={300}
                            onChange={(event) =>
                                onChange({
                                    ...output,
                                    fields: output.fields.map((one, at) =>
                                        at === index
                                            ? { ...one, description: event.target.value }
                                            : one,
                                    ),
                                })
                            }
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t('inspector.removeField', { name: field.name })}
                            className="size-7 flex-none p-0 text-muted-foreground"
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
            {output.fields.length < MAX_PIPELINE_LIST_LENGTH && (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="self-start px-1 text-link"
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
    );
}

/** "→ <block>": where the output goes; for a wire that goes back, its "max" too. */
function GoesTo({
    node,
    graph,
    output,
    loops,
    readOnly,
    onWire,
    onLoopMax,
    onReturnMode,
}: {
    readonly node: PipelineNode;
    readonly graph: PipelineGraph;
    readonly output: NodeOutput;
    readonly loops: ReadonlySet<string>;
    readonly readOnly: boolean;
    readonly onWire: (output: string, target: string | null) => void;
    readonly onLoopMax: (edgeId: string, maxLoops: number | null) => void;
    readonly onReturnMode: (edgeId: string, mode: ReturnMode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const labelOf = useNodeLabel(graph);
    const maxId = useId();
    const edge = graph.edges.find(
        (one) => one.source === node.id && one.sourceOutput === output.key,
    );
    const targets = graph.nodes.filter(({ kind }) => kind !== PipelineNodeKind.enum.start);
    const loop = edge !== undefined && loops.has(edge.id);
    const toAgent =
        graph.nodes.find(({ id }) => id === edge?.target)?.kind === PipelineNodeKind.enum.agent;
    const modeName = useId();
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
                <ArrowRight
                    aria-hidden="true"
                    className="size-3.5 flex-none text-muted-foreground"
                />
                <Select
                    value={edge?.target ?? STOPS}
                    disabled={readOnly}
                    onValueChange={(value) => onWire(output.key, value === STOPS ? null : value)}
                >
                    <SelectTrigger
                        inputSize="sm"
                        aria-label={t('inspector.goesTo', { output: output.label })}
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
            {loop && edge && (
                <div className="flex items-center gap-2 ps-5 text-small text-muted-foreground">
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
            )}
            {loop && edge && toAgent && (
                <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0 ps-5">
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
