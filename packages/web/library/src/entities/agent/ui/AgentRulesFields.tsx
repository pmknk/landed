import {
    AgentCheckKind,
    BlockName,
    MAX_AGENT_RULE_LIST_LENGTH,
    MAX_RULE_RETRIES,
    MILESTONE_REF_PREFIX,
    type AgentCheck,
    type AgentRule,
    type Block,
    type Milestone,
} from '@landed/contracts';
import {
    Badge,
    Button,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { ArrowRight, Flag, Plus, X } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';

/** An output a check may name: its key, its label and its fields. */
export interface CheckOutputChoice {
    readonly key: string;
    readonly label: string;
    readonly fields: readonly string[];
}

interface CommonProps {
    readonly readOnly: boolean;
    /** Smaller controls and one column, for the pipeline inspector. */
    readonly compact?: boolean;
}

/** A new id for a rule or a check: short, unique enough within one agent. */
export function newRuleId(prefix: 'rule' | 'check'): string {
    return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/** A milestone key or field name from what was typed: `Found suspect commit` → `found_suspect_commit`. */
export function nameOf(typed: string): string {
    const name = typed
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^[^a-z]+/, '')
        .replace(/_+$/, '')
        .slice(0, 40);
    return BlockName.safeParse(name).success ? name : '';
}

const ROW = 'flex flex-col gap-2 rounded-box border border-line p-3';
const INHERITED_ROW = 'flex flex-col gap-1 rounded-box border border-dashed border-line p-2.5';
const SMALL_LABEL = 'text-small text-muted-foreground';

function RemoveButton({
    label,
    onClick,
}: {
    readonly label: string;
    readonly onClick: () => void;
}) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={label}
            className="size-7 flex-none p-0 text-muted-foreground"
            onClick={onClick}
        >
            <X aria-hidden="true" />
        </Button>
    );
}

function AddButton({
    children,
    onClick,
    disabled,
}: {
    readonly children: ReactNode;
    readonly onClick: () => void;
    readonly disabled?: boolean;
}) {
    return (
        <Button
            type="button"
            variant="secondary"
            size="sm"
            className="self-start"
            disabled={disabled}
            onClick={onClick}
        >
            <Plus aria-hidden="true" className="size-3.5!" />
            {children}
        </Button>
    );
}

/** The heading over items that come from the library agent, read-only here. */
function FromAgent({ children }: { readonly children: ReactNode }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <div className="flex flex-col gap-1.5">
            <span className={SMALL_LABEL}>{t('rules.fromAgent')}</span>
            {children}
        </div>
    );
}

function MilestoneChip({ milestone }: { readonly milestone: Milestone | string }) {
    const label = typeof milestone === 'string' ? milestone : milestone.label;
    return (
        <span className="inline-flex h-6 max-w-full items-center gap-1 rounded-[6px] bg-mod-bg px-1.5 text-small font-medium text-mod-text">
            <Flag aria-hidden="true" className="size-3 flex-none" strokeWidth={2} />
            <span className="truncate">{label}</span>
        </span>
    );
}

// ---------------------------------------------------------------------------------------------
// Milestones

export interface MilestonesFieldProps extends CommonProps {
    readonly milestones: readonly Milestone[];
    readonly onChange: (milestones: Milestone[]) => void;
    /** The library agent's milestones, shown read-only above a block's own. */
    readonly inherited?: readonly Milestone[];
}

/**
 * What the agent reports while it works: each milestone's name, its key (the tool is
 * `mcp__landed__milestone_<key>`), when to report it, and the fields it reports.
 */
export function MilestonesField({
    milestones,
    onChange,
    inherited = [],
    readOnly,
    compact = false,
}: MilestonesFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const size = compact ? 'sm' : undefined;
    const set = (index: number, milestone: Milestone) =>
        onChange(milestones.map((one, at) => (at === index ? milestone : one)));
    const taken = new Set([...inherited, ...milestones].map(({ key }) => key));

    return (
        <div className="flex flex-col gap-2">
            {inherited.length > 0 && (
                <FromAgent>
                    {inherited.map((milestone) => (
                        <div key={milestone.key} className={INHERITED_ROW}>
                            <MilestoneChip milestone={milestone} />
                            <code className="font-mono text-mono-sm text-muted-foreground">
                                {milestone.key}
                                {milestone.fields.length > 0 &&
                                    ` (${milestone.fields.map(({ name }) => name).join(', ')})`}
                            </code>
                        </div>
                    ))}
                </FromAgent>
            )}
            {milestones.map((milestone, index) => (
                <div key={index} className={ROW}>
                    <div className="flex items-start gap-2">
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                            <Input
                                inputSize={size}
                                aria-label={t('rules.milestoneLabel')}
                                placeholder={t('rules.milestoneLabelPlaceholder')}
                                value={milestone.label}
                                maxLength={60}
                                readOnly={readOnly}
                                onChange={(event) => {
                                    const label = event.target.value;
                                    const derived = nameOf(milestone.label);
                                    const key =
                                        milestone.key === '' || milestone.key === derived
                                            ? nameOf(label)
                                            : milestone.key;
                                    set(index, { ...milestone, label, key });
                                }}
                            />
                            <div className="flex items-center gap-2">
                                <span className={`${SMALL_LABEL} flex-none`}>{t('rules.key')}</span>
                                <Input
                                    inputSize="sm"
                                    aria-label={t('rules.key')}
                                    className="font-mono"
                                    value={milestone.key}
                                    maxLength={40}
                                    readOnly={readOnly}
                                    onChange={(event) =>
                                        set(index, {
                                            ...milestone,
                                            key: event.target.value
                                                .toLowerCase()
                                                .replace(/[^a-z0-9_]/g, ''),
                                        })
                                    }
                                />
                            </div>
                        </div>
                        {!readOnly && (
                            <RemoveButton
                                label={t('remove', { name: milestone.label || milestone.key })}
                                onClick={() => onChange(milestones.filter((_, at) => at !== index))}
                            />
                        )}
                    </div>
                    <Input
                        inputSize={size}
                        aria-label={t('rules.milestoneWhen')}
                        placeholder={t('rules.milestoneWhenPlaceholder')}
                        value={milestone.description}
                        maxLength={300}
                        readOnly={readOnly}
                        onChange={(event) =>
                            set(index, { ...milestone, description: event.target.value })
                        }
                    />
                    <span className={SMALL_LABEL}>{t('rules.fields')}</span>
                    <ul className="flex flex-col gap-1.5">
                        {milestone.fields.map((field, at) => (
                            <li key={at} className="flex items-center gap-1.5">
                                <Input
                                    inputSize="sm"
                                    aria-label={t('rules.fieldName')}
                                    placeholder="sha"
                                    className="w-28 flex-none font-mono"
                                    value={field.name}
                                    maxLength={40}
                                    readOnly={readOnly}
                                    onChange={(event) =>
                                        set(index, {
                                            ...milestone,
                                            fields: milestone.fields.map((one, i) =>
                                                i === at
                                                    ? {
                                                          ...one,
                                                          name: event.target.value
                                                              .toLowerCase()
                                                              .replace(/[^a-z0-9_]/g, ''),
                                                      }
                                                    : one,
                                            ),
                                        })
                                    }
                                />
                                <Input
                                    inputSize="sm"
                                    aria-label={t('rules.fieldDescription')}
                                    placeholder={t('rules.fieldDescriptionPlaceholder')}
                                    value={field.description}
                                    maxLength={300}
                                    readOnly={readOnly}
                                    onChange={(event) =>
                                        set(index, {
                                            ...milestone,
                                            fields: milestone.fields.map((one, i) =>
                                                i === at
                                                    ? { ...one, description: event.target.value }
                                                    : one,
                                            ),
                                        })
                                    }
                                />
                                {!readOnly && (
                                    <RemoveButton
                                        label={t('remove', { name: field.name })}
                                        onClick={() =>
                                            set(index, {
                                                ...milestone,
                                                fields: milestone.fields.filter((_, i) => i !== at),
                                            })
                                        }
                                    />
                                )}
                            </li>
                        ))}
                    </ul>
                    {!readOnly && (
                        <AddButton
                            disabled={milestone.fields.length >= 20}
                            onClick={() =>
                                set(index, {
                                    ...milestone,
                                    fields: [...milestone.fields, { name: '', description: '' }],
                                })
                            }
                        >
                            {t('rules.addField')}
                        </AddButton>
                    )}
                </div>
            ))}
            {milestones.length === 0 && inherited.length === 0 && (
                <p className={SMALL_LABEL}>{t('rules.noMilestones')}</p>
            )}
            {!readOnly && (
                <AddButton
                    disabled={milestones.length >= MAX_AGENT_RULE_LIST_LENGTH}
                    onClick={() => {
                        let key = 'milestone';
                        for (let n = 2; taken.has(key); n += 1) key = `milestone_${n}`;
                        onChange([...milestones, { key, label: '', description: '', fields: [] }]);
                    }}
                >
                    {t('rules.addMilestone')}
                </AddButton>
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------------------------
// Rules

export interface RulesFieldProps extends CommonProps {
    readonly rules: readonly AgentRule[];
    readonly onChange: (rules: AgentRule[]) => void;
    /** Every milestone a rule may react to: the agent's and the block's own. */
    readonly milestones: readonly Milestone[];
    /** The workspace's blocks. */
    readonly blocks: readonly Block[];
    /** The library agent's rules, shown read-only above a block's own. */
    readonly inherited?: readonly AgentRule[];
}

/** One line of a rule, read: "When ⚑ Found suspect commit → Deploys for commit → agent". */
export function RuleSummary({
    rule,
    milestones,
    blocks,
}: {
    readonly rule: AgentRule;
    readonly milestones: readonly Milestone[];
    readonly blocks: readonly Block[];
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const milestone = milestones.find(({ key }) => key === rule.milestone);
    const block = blocks.find(({ id }) => id === rule.blockId);
    return (
        <span className="flex flex-wrap items-center gap-1.5 text-small">
            <span className="text-muted-foreground">{t('rules.when')}</span>
            <MilestoneChip milestone={milestone ?? rule.milestone} />
            <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className="font-medium">{block?.name ?? t('rules.missingBlock')}</span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className="text-muted-foreground">{t('rules.toAgent')}</span>
        </span>
    );
}

/**
 * "When <milestone> → Do <block> with inputs from `@milestone.<field>` → Then give the result
 * to the agent", and on Failed how many times to try again first.
 */
export function RulesField({
    rules,
    onChange,
    milestones,
    blocks,
    inherited = [],
    readOnly,
    compact = false,
}: RulesFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const size = compact ? 'sm' : undefined;
    const set = (index: number, rule: AgentRule) =>
        onChange(rules.map((one, at) => (at === index ? rule : one)));
    const usable = milestones.filter(({ key }) => key !== '');

    return (
        <div className="flex flex-col gap-2">
            {inherited.length > 0 && (
                <FromAgent>
                    {inherited.map((rule) => (
                        <div key={rule.id} className={INHERITED_ROW}>
                            <RuleSummary rule={rule} milestones={milestones} blocks={blocks} />
                        </div>
                    ))}
                </FromAgent>
            )}
            {rules.map((rule, index) => (
                <RuleRow
                    key={rule.id}
                    rule={rule}
                    milestones={usable}
                    blocks={blocks}
                    size={size}
                    readOnly={readOnly}
                    onChange={(next) => set(index, next)}
                    onRemove={() => onChange(rules.filter((_, at) => at !== index))}
                />
            ))}
            {rules.length === 0 && inherited.length === 0 && (
                <p className={SMALL_LABEL}>{t('rules.noRules')}</p>
            )}
            {!readOnly && (
                <AddButton
                    disabled={
                        usable.length === 0 ||
                        blocks.length === 0 ||
                        rules.length >= MAX_AGENT_RULE_LIST_LENGTH
                    }
                    onClick={() => {
                        const block = blocks[0];
                        const milestone = usable[0];
                        if (block === undefined || milestone === undefined) return;
                        onChange([
                            ...rules,
                            {
                                id: newRuleId('rule'),
                                milestone: milestone.key,
                                blockId: block.id,
                                inputs: inputsFor(block, milestone),
                                retries: 0,
                            },
                        ]);
                    }}
                >
                    {t('rules.addRule')}
                </AddButton>
            )}
            {!readOnly && usable.length === 0 && (
                <p className={SMALL_LABEL}>{t('rules.needsMilestone')}</p>
            )}
        </div>
    );
}

/** A block's inputs, each filled from the milestone's field of the same name if it has one. */
function inputsFor(block: Block, milestone: Milestone | undefined): AgentRule['inputs'] {
    return block.inputs.map((input) => ({
        name: input.name,
        value: milestone?.fields.some(({ name }) => name === input.name)
            ? `${MILESTONE_REF_PREFIX}${input.name}`
            : '',
    }));
}

function RuleRow({
    rule,
    milestones,
    blocks,
    size,
    readOnly,
    onChange,
    onRemove,
}: {
    readonly rule: AgentRule;
    readonly milestones: readonly Milestone[];
    readonly blocks: readonly Block[];
    readonly size: 'sm' | undefined;
    readonly readOnly: boolean;
    readonly onChange: (rule: AgentRule) => void;
    readonly onRemove: () => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const whenId = useId();
    const doId = useId();
    const retriesId = useId();
    const milestone = milestones.find(({ key }) => key === rule.milestone);
    const block = blocks.find(({ id }) => id === rule.blockId);
    const refs = milestone?.fields.map(({ name }) => `${MILESTONE_REF_PREFIX}${name}`) ?? [];

    return (
        <div className={ROW}>
            <div className="flex items-center gap-2">
                <label htmlFor={whenId} className={`${SMALL_LABEL} w-10 flex-none`}>
                    {t('rules.when')}
                </label>
                <Select
                    value={rule.milestone}
                    disabled={readOnly}
                    onValueChange={(key) => onChange({ ...rule, milestone: key })}
                >
                    <SelectTrigger id={whenId} inputSize={size} aria-invalid={!milestone}>
                        <SelectValue placeholder={t('rules.pickMilestone')} />
                    </SelectTrigger>
                    <SelectContent>
                        {milestones.map((one) => (
                            <SelectItem key={one.key} value={one.key}>
                                {one.label || one.key}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {!readOnly && <RemoveButton label={t('rules.removeRule')} onClick={onRemove} />}
            </div>
            <div className="flex items-center gap-2">
                <label htmlFor={doId} className={`${SMALL_LABEL} w-10 flex-none`}>
                    {t('rules.do')}
                </label>
                <Select
                    value={rule.blockId}
                    disabled={readOnly}
                    onValueChange={(id) => {
                        const next = blocks.find((one) => one.id === id);
                        onChange({
                            ...rule,
                            blockId: id,
                            inputs: next ? inputsFor(next, milestone) : [],
                        });
                    }}
                >
                    <SelectTrigger id={doId} inputSize={size} aria-invalid={!block}>
                        <SelectValue placeholder={t('rules.pickBlock')} />
                    </SelectTrigger>
                    <SelectContent>
                        {blocks.map((one) => (
                            <SelectItem key={one.id} value={one.id}>
                                {one.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            {block && block.inputs.length > 0 && (
                <fieldset className="flex flex-col gap-1.5 ps-12">
                    <legend className={`${SMALL_LABEL} mb-1`}>{t('rules.inputs')}</legend>
                    {block.inputs.map((input) => {
                        const value = rule.inputs.find(({ name }) => name === input.name)?.value;
                        return (
                            <div key={input.name} className="flex items-center gap-2">
                                <code className="w-20 flex-none truncate font-mono text-mono-sm">
                                    {input.name}
                                </code>
                                <Input
                                    inputSize="sm"
                                    aria-label={t('rules.inputValue', { name: input.name })}
                                    className="font-mono"
                                    placeholder={refs[0] ?? ''}
                                    value={value ?? ''}
                                    maxLength={2000}
                                    readOnly={readOnly}
                                    onChange={(event) => {
                                        const others = rule.inputs.filter(
                                            ({ name }) => name !== input.name,
                                        );
                                        const text = event.target.value;
                                        onChange({
                                            ...rule,
                                            inputs: block.inputs.flatMap((one) =>
                                                one.name === input.name
                                                    ? text === ''
                                                        ? []
                                                        : [{ name: one.name, value: text }]
                                                    : others.filter(
                                                          ({ name }) => name === one.name,
                                                      ),
                                            ),
                                        });
                                    }}
                                />
                            </div>
                        );
                    })}
                    {refs.length > 0 && (
                        <p className={SMALL_LABEL}>
                            {t('rules.refsHint')}{' '}
                            <code className="font-mono text-mono-sm">{refs.join(' ')}</code>
                        </p>
                    )}
                </fieldset>
            )}
            <p className="flex items-center gap-1.5 ps-12 text-small text-muted-foreground">
                <ArrowRight aria-hidden="true" className="size-3.5" />
                {t('rules.then')}
            </p>
            <div className="flex flex-wrap items-center gap-2 ps-12 text-small">
                <label htmlFor={retriesId} className="text-muted-foreground">
                    {t('rules.onFailed')}
                </label>
                <Input
                    id={retriesId}
                    inputSize="sm"
                    type="number"
                    className="w-14"
                    min={0}
                    max={MAX_RULE_RETRIES}
                    value={rule.retries}
                    readOnly={readOnly}
                    onChange={(event) => {
                        const retries = Math.max(
                            0,
                            Math.min(MAX_RULE_RETRIES, Math.round(Number(event.target.value) || 0)),
                        );
                        onChange({ ...rule, retries });
                    }}
                />
                <span className="text-muted-foreground">{t('rules.retriesThen')}</span>
            </div>
        </div>
    );
}

// ---------------------------------------------------------------------------------------------
// Checks

export interface ChecksFieldProps extends CommonProps {
    readonly checks: readonly AgentCheck[];
    readonly onChange: (checks: AgentCheck[]) => void;
    /** The outputs a check may name; `null` where they are not known (the library agent). */
    readonly outputs: readonly CheckOutputChoice[] | null;
    readonly milestones: readonly Milestone[];
    /** The workspace's blocks; only script blocks can be a custom check. */
    readonly blocks: readonly Block[];
    /** The library agent's checks, shown read-only above a block's own. */
    readonly inherited?: readonly AgentCheck[];
    /** "Tries to fix [N] then the ticket goes to Inbox", where it is set (the library agent). */
    readonly tries?: { readonly value: number; readonly onChange: (tries: number) => void };
}

/** The names a check summary uses for an output, a milestone and a block. */
export interface CheckNames {
    readonly output: (key: string) => string;
    readonly milestone: (key: string) => string;
    readonly block: (id: string) => string;
}

/** One check, read: "Bug: line not empty", "Fixed only after Tests pass", "Script: Lint passes". */
export function useCheckSummary(): (check: AgentCheck, names: CheckNames) => string {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (check, names) => {
        switch (check.kind) {
            case AgentCheckKind.enum.fields:
                return t('rules.checkFieldsSummary', {
                    output: names.output(check.output),
                    fields: check.fields.join(', '),
                });
            case AgentCheckKind.enum.afterMilestone:
                return t('rules.checkAfterSummary', {
                    output: names.output(check.output),
                    milestone: names.milestone(check.milestone),
                });
            case AgentCheckKind.enum.script:
                return t('rules.checkScriptSummary', { block: names.block(check.blockId) });
        }
    };
}

/**
 * What the agent's answer must pass before it hands off: an output's fields not empty, an
 * output only after a milestone, or a script block that reads `LANDED_IN_ANSWER` and passes
 * on exit 0. A failed check goes back to the agent in the same session.
 */
export function ChecksField({
    checks,
    onChange,
    outputs,
    milestones,
    blocks,
    inherited = [],
    tries,
    readOnly,
    compact = false,
}: ChecksFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const summary = useCheckSummary();
    const triesId = useId();
    const scripts = blocks.filter((block) => block.kind === 'script');
    const set = (index: number, check: AgentCheck) =>
        onChange(checks.map((one, at) => (at === index ? check : one)));
    const names = {
        output: (key: string) => outputs?.find((one) => one.key === key)?.label ?? key,
        milestone: (key: string) => milestones.find((one) => one.key === key)?.label ?? key,
        block: (id: string) => blocks.find((one) => one.id === id)?.name ?? t('rules.missingBlock'),
    };
    const firstOutput = outputs?.[0];

    return (
        <div className="flex flex-col gap-2">
            {inherited.length > 0 && (
                <FromAgent>
                    {inherited.map((check) => (
                        <div key={check.id} className={INHERITED_ROW}>
                            <span className="text-small">{summary(check, names)}</span>
                        </div>
                    ))}
                </FromAgent>
            )}
            {checks.map((check, index) => (
                <CheckRow
                    key={check.id}
                    check={check}
                    outputs={outputs}
                    milestones={milestones}
                    scripts={scripts}
                    size={compact ? 'sm' : undefined}
                    readOnly={readOnly}
                    onChange={(next) => set(index, next)}
                    onRemove={() => onChange(checks.filter((_, at) => at !== index))}
                />
            ))}
            {checks.length === 0 && inherited.length === 0 && (
                <p className={SMALL_LABEL}>{t('rules.noChecks')}</p>
            )}
            {!readOnly && (
                <AddButton
                    disabled={checks.length >= MAX_AGENT_RULE_LIST_LENGTH}
                    onClick={() =>
                        onChange([
                            ...checks,
                            {
                                id: newRuleId('check'),
                                kind: AgentCheckKind.enum.fields,
                                output: firstOutput?.key ?? '',
                                fields: firstOutput?.fields.slice(0, 1) ?? [],
                            } as AgentCheck,
                        ])
                    }
                >
                    {t('rules.addCheck')}
                </AddButton>
            )}
            {tries && (
                <div className="flex flex-wrap items-center gap-2 text-small">
                    <label htmlFor={triesId} className="text-muted-foreground">
                        {t('rules.triesBefore')}
                    </label>
                    <Input
                        id={triesId}
                        inputSize="sm"
                        type="number"
                        className="w-14"
                        min={1}
                        max={5}
                        value={tries.value}
                        readOnly={readOnly}
                        onChange={(event) =>
                            tries.onChange(
                                Math.max(
                                    1,
                                    Math.min(5, Math.round(Number(event.target.value) || 1)),
                                ),
                            )
                        }
                    />
                    <span className="text-muted-foreground">{t('rules.triesAfter')}</span>
                </div>
            )}
        </div>
    );
}

function CheckRow({
    check,
    outputs,
    milestones,
    scripts,
    size,
    readOnly,
    onChange,
    onRemove,
}: {
    readonly check: AgentCheck;
    readonly outputs: readonly CheckOutputChoice[] | null;
    readonly milestones: readonly Milestone[];
    readonly scripts: readonly Block[];
    readonly size: 'sm' | undefined;
    readonly readOnly: boolean;
    readonly onChange: (check: AgentCheck) => void;
    readonly onRemove: () => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const kindId = useId();
    const outputId = useId();
    const milestoneId = useId();
    const blockId = useId();
    const output = 'output' in check ? check.output : '';
    const outputChoice = outputs?.find(({ key }) => key === output);

    const toKind = (kind: AgentCheckKind): AgentCheck => {
        if (kind === AgentCheckKind.enum.script) {
            return { id: check.id, kind, blockId: scripts[0]?.id ?? '' } as AgentCheck;
        }
        const out = output || outputs?.[0]?.key || '';
        if (kind === AgentCheckKind.enum.afterMilestone) {
            return { id: check.id, kind, output: out, milestone: milestones[0]?.key ?? '' };
        }
        const fields = outputs?.find(({ key }) => key === out)?.fields.slice(0, 1) ?? [];
        return { id: check.id, kind, output: out, fields: [...fields] };
    };

    return (
        <div className={ROW}>
            <div className="flex items-center gap-2">
                <label htmlFor={kindId} className="sr-only">
                    {t('rules.checkKind')}
                </label>
                <Select
                    value={check.kind}
                    disabled={readOnly}
                    onValueChange={(kind) => onChange(toKind(AgentCheckKind.parse(kind)))}
                >
                    <SelectTrigger id={kindId} inputSize={size}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {AgentCheckKind.options.map((kind) => (
                            <SelectItem key={kind} value={kind}>
                                {t(`rules.checkKinds.${kind}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {!readOnly && <RemoveButton label={t('rules.removeCheck')} onClick={onRemove} />}
            </div>

            {check.kind !== AgentCheckKind.enum.script && (
                <div className="flex items-center gap-2">
                    <label htmlFor={outputId} className={`${SMALL_LABEL} w-14 flex-none`}>
                        {t('rules.output')}
                    </label>
                    {outputs === null ? (
                        <Input
                            id={outputId}
                            inputSize="sm"
                            className="font-mono"
                            placeholder="bug"
                            value={check.output}
                            maxLength={40}
                            readOnly={readOnly}
                            onChange={(event) =>
                                onChange({
                                    ...check,
                                    output: event.target.value
                                        .toLowerCase()
                                        .replace(/[^a-z0-9_]/g, ''),
                                })
                            }
                        />
                    ) : (
                        <Select
                            value={check.output || undefined}
                            disabled={readOnly}
                            onValueChange={(key) =>
                                onChange(
                                    check.kind === AgentCheckKind.enum.fields
                                        ? {
                                              ...check,
                                              output: key,
                                              fields:
                                                  outputs
                                                      .find((one) => one.key === key)
                                                      ?.fields.slice(0, 1) ?? [],
                                          }
                                        : { ...check, output: key },
                                )
                            }
                        >
                            <SelectTrigger
                                id={outputId}
                                inputSize="sm"
                                aria-invalid={outputChoice === undefined}
                            >
                                <SelectValue placeholder={t('rules.pickOutput')} />
                            </SelectTrigger>
                            <SelectContent>
                                {outputs.map((one) => (
                                    <SelectItem key={one.key} value={one.key}>
                                        {one.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                </div>
            )}

            {check.kind === AgentCheckKind.enum.fields && (
                <fieldset className="flex flex-col gap-1">
                    <legend className={`${SMALL_LABEL} mb-1`}>{t('rules.notEmpty')}</legend>
                    {outputChoice ? (
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {outputChoice.fields.map((field) => (
                                <label key={field} className="flex items-center gap-1.5 text-small">
                                    <input
                                        type="checkbox"
                                        className={NATIVE_CHOICE}
                                        checked={check.fields.includes(field)}
                                        disabled={readOnly}
                                        onChange={(event) =>
                                            onChange({
                                                ...check,
                                                fields: event.target.checked
                                                    ? [...check.fields, field]
                                                    : check.fields.filter((one) => one !== field),
                                            })
                                        }
                                    />
                                    <code className="font-mono text-mono-sm">{field}</code>
                                </label>
                            ))}
                            {outputChoice.fields.length === 0 && (
                                <span className={SMALL_LABEL}>{t('rules.noFields')}</span>
                            )}
                        </div>
                    ) : (
                        <Input
                            inputSize="sm"
                            aria-label={t('rules.notEmpty')}
                            className="font-mono"
                            placeholder="line, cause"
                            value={check.fields.join(', ')}
                            readOnly={readOnly}
                            onChange={(event) =>
                                onChange({
                                    ...check,
                                    fields: event.target.value
                                        .split(/[\s,]+/)
                                        .map((one) => one.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                                        .filter((one, at, all) =>
                                            one === '' ? at === all.length - 1 : true,
                                        ),
                                })
                            }
                        />
                    )}
                </fieldset>
            )}

            {check.kind === AgentCheckKind.enum.afterMilestone && (
                <div className="flex items-center gap-2">
                    <label htmlFor={milestoneId} className={`${SMALL_LABEL} w-14 flex-none`}>
                        {t('rules.after')}
                    </label>
                    <Select
                        value={check.milestone || undefined}
                        disabled={readOnly}
                        onValueChange={(key) => onChange({ ...check, milestone: key })}
                    >
                        <SelectTrigger id={milestoneId} inputSize="sm">
                            <SelectValue placeholder={t('rules.pickMilestone')} />
                        </SelectTrigger>
                        <SelectContent>
                            {milestones.map((one) => (
                                <SelectItem key={one.key} value={one.key}>
                                    {one.label || one.key}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}

            {check.kind === AgentCheckKind.enum.script && (
                <>
                    <div className="flex items-center gap-2">
                        <label htmlFor={blockId} className={`${SMALL_LABEL} w-14 flex-none`}>
                            {t('rules.script')}
                        </label>
                        <Select
                            value={check.blockId || undefined}
                            disabled={readOnly}
                            onValueChange={(id) => onChange({ ...check, blockId: id })}
                        >
                            <SelectTrigger id={blockId} inputSize="sm">
                                <SelectValue placeholder={t('rules.pickScript')} />
                            </SelectTrigger>
                            <SelectContent>
                                {scripts.map((one) => (
                                    <SelectItem key={one.id} value={one.id}>
                                        {one.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <p className={SMALL_LABEL}>
                        {t('rules.scriptText')}{' '}
                        <Badge variant="neutral" className="font-mono">
                            LANDED_IN_ANSWER
                        </Badge>
                    </p>
                </>
            )}
        </div>
    );
}
