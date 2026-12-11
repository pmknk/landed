import {
    PickConditionKind,
    type Pipeline,
    type PipelinePickRule,
    type Project,
} from '@landed/contracts';
import {
    Button,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { ArrowDown, ArrowUp, GripVertical, Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PipelineIcon } from '../../../entities/pipeline';
import { useSavePickRules } from '../../../features/manage-pipelines';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

const CONFLICT = 409;

export interface PickRulesPanelProps {
    readonly workspaceId: string;
    readonly project: Project;
    readonly pipelines: readonly Pipeline[];
    readonly rules: readonly PipelinePickRule[];
    readonly rulesVersion: number;
    /** The workspace's repository keys, for the repository conditions. */
    readonly repositoryKeys: readonly string[];
    readonly canEdit: boolean;
}

/** One rule being edited; `key` keeps React's rows stable while they move. */
interface DraftRule extends PipelinePickRule {
    readonly key: number;
}

/**
 * "Which pipeline a new ticket gets": the project's pick rules in order — the first that
 * matches a new ticket picks its pipeline —, then "Anything else → <default>". Owners and
 * Admins add, change, remove and reorder rules (drag a row by its handle, or use its up and
 * down buttons) and save them all at once.
 */
export function PickRulesPanel({
    workspaceId,
    project,
    pipelines,
    rules,
    rulesVersion,
    repositoryKeys,
    canEdit,
}: PickRulesPanelProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const announce = useAnnounce();
    const headingId = useId();
    const save = useSavePickRules(workspaceId, project.id);
    const [draft, setDraft] = useState<DraftRule[]>(() =>
        rules.map((rule, index) => ({ ...rule, key: index })),
    );
    const [nextKey, setNextKey] = useState(rules.length);
    const [dragging, setDragging] = useState<number | null>(null);
    const [dirty, setDirty] = useState(false);
    const fallback = pipelines.find(({ isDefault }) => isDefault) ?? pipelines[0];

    const change = (next: DraftRule[]) => {
        setDraft(next);
        setDirty(true);
    };
    const move = (from: number, to: number) => {
        if (to < 0 || to >= draft.length || from === to) return;
        const next = [...draft];
        const [moved] = next.splice(from, 1);
        if (moved === undefined) return;
        next.splice(to, 0, moved);
        change(next);
        announce(t('rules.moved', { position: to + 1, count: draft.length }));
    };
    const valid = draft.every(({ condition }) => condition.value.trim() !== '');

    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-4"
        >
            <div className="flex flex-col gap-0.5">
                <h3 id={headingId} className="font-semibold">
                    {t('rules.heading')}
                </h3>
                <p className="text-small text-muted-foreground">{t('rules.intro')}</p>
            </div>
            <ol className="flex flex-col gap-2">
                {draft.map((rule, index) => (
                    <li
                        key={rule.key}
                        draggable={canEdit}
                        onDragStart={(event) => {
                            setDragging(index);
                            event.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(event) => {
                            if (dragging === null) return;
                            event.preventDefault();
                        }}
                        onDrop={(event) => {
                            event.preventDefault();
                            if (dragging !== null) move(dragging, index);
                            setDragging(null);
                        }}
                        onDragEnd={() => setDragging(null)}
                        className={`flex flex-col gap-2 rounded-box border bg-background p-2.5 ${
                            dragging === index ? 'border-primary opacity-60' : 'border-line'
                        }`}
                    >
                        <div className="flex items-center gap-1.5">
                            {canEdit && (
                                <GripVertical
                                    aria-hidden="true"
                                    className="size-4 flex-none cursor-grab text-faint"
                                />
                            )}
                            <span className="text-small font-medium text-muted-foreground">
                                {t('rules.if', { position: index + 1 })}
                            </span>
                            <span className="flex-1" />
                            {canEdit && (
                                <>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-7"
                                        disabled={index === 0}
                                        aria-label={t('rules.up', { position: index + 1 })}
                                        onClick={() => move(index, index - 1)}
                                    >
                                        <ArrowUp aria-hidden="true" />
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-7"
                                        disabled={index === draft.length - 1}
                                        aria-label={t('rules.down', { position: index + 1 })}
                                        onClick={() => move(index, index + 1)}
                                    >
                                        <ArrowDown aria-hidden="true" />
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-7"
                                        aria-label={t('rules.remove', { position: index + 1 })}
                                        onClick={() =>
                                            change(draft.filter((_, at) => at !== index))
                                        }
                                    >
                                        <X aria-hidden="true" />
                                    </Button>
                                </>
                            )}
                        </div>
                        <RuleFields
                            rule={rule}
                            position={index + 1}
                            project={project}
                            pipelines={pipelines}
                            repositoryKeys={repositoryKeys}
                            disabled={!canEdit}
                            onChange={(next) =>
                                change(
                                    draft.map((one, at) =>
                                        at === index ? { ...next, key: one.key } : one,
                                    ),
                                )
                            }
                        />
                    </li>
                ))}
                <li className="flex items-center gap-2 rounded-box border border-dashed border-line-3 px-3 py-2.5 text-small">
                    <span className="text-muted-foreground">{t('rules.anythingElse')}</span>
                    <span aria-hidden="true" className="text-faint">
                        →
                    </span>
                    {fallback && <PipelineIcon pipeline={fallback} size="sm" />}
                    <span className="font-medium">{fallback?.name}</span>
                </li>
            </ol>
            {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={draft.length >= 20 || fallback === undefined}
                        onClick={() => {
                            change([
                                ...draft,
                                {
                                    key: nextKey,
                                    condition: {
                                        kind: 'type',
                                        value:
                                            project.ticketTypes[1]?.name ??
                                            project.ticketTypes[0]?.name ??
                                            '',
                                    },
                                    pipelineId: fallback?.id ?? '',
                                },
                            ]);
                            setNextKey(nextKey + 1);
                        }}
                    >
                        <Plus aria-hidden="true" className="size-3.5!" />
                        {t('rules.add')}
                    </Button>
                    {dirty && (
                        <Button
                            type="button"
                            size="sm"
                            loading={save.isPending}
                            loadingLabel=""
                            disabled={!valid}
                            onClick={() =>
                                save.mutate(
                                    {
                                        rules: draft.map(({ condition, pipelineId }) => ({
                                            condition: {
                                                ...condition,
                                                value: condition.value.trim(),
                                            },
                                            pipelineId,
                                        })),
                                        version: rulesVersion,
                                    },
                                    {
                                        onSuccess: () => {
                                            setDirty(false);
                                            announce(t('rules.saved'), { snackbar: 'ok' });
                                        },
                                        onError: (error) =>
                                            announce(
                                                t(
                                                    error instanceof ApiError &&
                                                        error.status === CONFLICT
                                                        ? 'rules.conflict'
                                                        : 'rules.failed',
                                                ),
                                                { snackbar: 'err' },
                                            ),
                                    },
                                )
                            }
                        >
                            {t('rules.save')}
                        </Button>
                    )}
                    {dirty && (
                        <span aria-live="polite" className="text-small text-muted-foreground">
                            {t('rules.unsaved')}
                        </span>
                    )}
                </div>
            )}
        </section>
    );
}

/** A rule's condition (what it looks at and the value) and the pipeline it picks. */
function RuleFields({
    rule,
    position,
    project,
    pipelines,
    repositoryKeys,
    disabled,
    onChange,
}: {
    readonly rule: PipelinePickRule;
    readonly position: number;
    readonly project: Project;
    readonly pipelines: readonly Pipeline[];
    readonly repositoryKeys: readonly string[];
    readonly disabled: boolean;
    readonly onChange: (rule: PipelinePickRule) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const { kind, value } = rule.condition;
    const choices =
        kind === 'type'
            ? project.ticketTypes.map(({ name }) => name)
            : kind === 'label'
              ? null
              : repositoryKeys;
    const setCondition = (next: Partial<PipelinePickRule['condition']>) =>
        onChange({ ...rule, condition: { ...rule.condition, ...next } });
    return (
        <div className="grid grid-cols-2 gap-2">
            <Select
                value={kind}
                disabled={disabled}
                onValueChange={(next) => {
                    const parsed = PickConditionKind.safeParse(next);
                    if (!parsed.success) return;
                    const first =
                        parsed.data === 'type'
                            ? (project.ticketTypes[0]?.name ?? '')
                            : parsed.data === 'label'
                              ? ''
                              : (repositoryKeys[0] ?? '');
                    setCondition({ kind: parsed.data, value: first });
                }}
            >
                <SelectTrigger aria-label={t('rules.kindLabel', { position })}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {PickConditionKind.options.map((one) => (
                        <SelectItem key={one} value={one}>
                            {t(`rules.kinds.${one}`)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {choices === null ? (
                <Input
                    type="text"
                    value={value}
                    disabled={disabled}
                    maxLength={60}
                    placeholder={t('rules.labelPlaceholder')}
                    aria-label={t('rules.valueLabel', { position })}
                    onChange={(event) => setCondition({ value: event.target.value })}
                />
            ) : (
                <Select
                    value={value}
                    disabled={disabled}
                    onValueChange={(next) => setCondition({ value: next })}
                >
                    <SelectTrigger aria-label={t('rules.valueLabel', { position })}>
                        <SelectValue placeholder={t('rules.choose')} />
                    </SelectTrigger>
                    <SelectContent>
                        {[...new Set([...choices, ...(value ? [value] : [])])].map((one) => (
                            <SelectItem key={one} value={one}>
                                {one}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
            <div className="col-span-2 flex items-center gap-2">
                <span aria-hidden="true" className="text-faint">
                    →
                </span>
                <Select
                    value={rule.pipelineId}
                    disabled={disabled}
                    onValueChange={(next) => onChange({ ...rule, pipelineId: next })}
                >
                    <SelectTrigger aria-label={t('rules.pipelineLabel', { position })}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {pipelines.map((pipeline) => (
                            <SelectItem key={pipeline.id} value={pipeline.id}>
                                <span className="inline-flex items-center gap-2">
                                    <PipelineIcon pipeline={pipeline} size="sm" />
                                    {pipeline.name}
                                </span>
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
        </div>
    );
}
