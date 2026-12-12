import {
    MAX_PIPELINE_LIST_LENGTH,
    MAX_WAIT_SECONDS,
    MIN_WAIT_POLL_SECONDS,
    MIN_WAIT_SECONDS,
    WAIT_HOOK_PATH,
    WAIT_HOOK_SIGNATURE_HEADER,
    WAIT_OUTPUT_TIMED_OUT,
    WaitMode,
    PipelineNodeKind,
    type PipelineGraph,
    type WaitHook,
    type WaitHookBranch,
    type WaitNode,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    CopyButton,
    Field,
    Input,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCreateWaitHook, useRevealWaitHook } from '../../../features/wait-hook';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { keyOf, uniqueKey } from '../model/editor-state';
import { secretNameOf } from './PushSettings';

/** Where a Wait block's webhooks are made: the project of the map. */
export interface WaitHookPlace {
    readonly workspaceId: string;
    readonly projectId: string;
}

/** Changes a Wait block; `renamed` carries a renamed webhook output's wire. */
export type WaitChange = (
    update: (node: WaitNode) => WaitNode,
    renamed?: ReadonlyMap<string, string>,
) => void;

/** Minutes as a number field shows them: whole, or with one decimal. */
const minutesOf = (seconds: number): number => Math.round((seconds / 60) * 10) / 10;

/** Seconds from minutes typed, kept within the wait's limits. */
const secondsOf = (minutes: number): number =>
    Math.min(MAX_WAIT_SECONDS, Math.max(MIN_WAIT_SECONDS, Math.round(minutes * 60)));

/**
 * A Wait block's settings: what it waits for — CI (the GitHub Actions runs of what Push & PR
 * pushed, polled by Landed), a signed call to its webhook, or some time — and for how long.
 * Nothing runs on the worker while the ticket waits.
 */
export function WaitSettings({
    node,
    graph,
    readOnly,
    place,
    onWait,
}: {
    readonly node: WaitNode;
    /** The map, for the agent blocks a Wait on sub-tickets may wait for. */
    readonly graph?: PipelineGraph;
    readonly readOnly: boolean;
    /** Undefined where no webhook can be made (a flow's map). */
    readonly place: WaitHookPlace | undefined;
    readonly onWait: WaitChange;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const set = (change: Partial<WaitNode>) => onWait((one) => ({ ...one, ...change }));
    return (
        <>
            <SegmentedControl
                legend={t('inspector.wait.mode')}
                value={node.mode}
                onValueChange={(mode) => set({ mode: WaitMode.parse(mode) })}
                options={WaitMode.options.map((mode) => ({
                    value: mode,
                    label: t(`inspector.wait.modes.${mode}`),
                    disabled: readOnly && mode !== node.mode,
                }))}
            />
            <p className="text-small text-muted-foreground">
                {t(`inspector.wait.modeText.${node.mode}`)}
            </p>
            {node.mode === WaitMode.enum.ci && (
                <CiFields node={node} readOnly={readOnly} set={set} />
            )}
            {node.mode === WaitMode.enum.webhook && (
                <WebhookFields node={node} readOnly={readOnly} place={place} onWait={onWait} />
            )}
            {node.mode === WaitMode.enum.subTickets && (
                <SubTicketsFields node={node} graph={graph} readOnly={readOnly} set={set} />
            )}
            {node.mode === WaitMode.enum.subTickets ? null : node.mode === WaitMode.enum.timer ? (
                <Field label={t('inspector.wait.timer')}>
                    <Input
                        inputSize="sm"
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={minutesOf(node.timerSeconds)}
                        readOnly={readOnly}
                        onChange={(event) =>
                            set({ timerSeconds: secondsOf(Number(event.target.value) || 0) })
                        }
                    />
                </Field>
            ) : (
                <Field
                    label={t('inspector.wait.timeout')}
                    description={t('inspector.wait.timeoutText')}
                >
                    <Input
                        inputSize="sm"
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={minutesOf(node.timeoutSeconds)}
                        readOnly={readOnly}
                        onChange={(event) =>
                            set({ timeoutSeconds: secondsOf(Number(event.target.value) || 0) })
                        }
                    />
                </Field>
            )}
        </>
    );
}

/** The value "every sub-ticket" has in the block picker. */
const ANY_BLOCK = '__any__';

/**
 * Sub-tickets: whose sub-tickets it waits for — every sub-ticket of the ticket, or those one
 * agent block that may split made.
 */
function SubTicketsFields({
    node,
    graph,
    readOnly,
    set,
}: {
    readonly node: WaitNode;
    readonly graph: PipelineGraph | undefined;
    readonly readOnly: boolean;
    readonly set: (change: Partial<WaitNode>) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const id = useId();
    const splitters = (graph?.nodes ?? []).flatMap((one) =>
        one.kind === PipelineNodeKind.enum.agent && one.maySplit ? [one] : [],
    );
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="font-medium">
                {t('inspector.wait.subTicketsFrom')}
            </label>
            <Select
                value={node.subTicketsFrom ?? ANY_BLOCK}
                disabled={readOnly}
                onValueChange={(value) =>
                    set({ subTicketsFrom: value === ANY_BLOCK ? null : value })
                }
            >
                <SelectTrigger id={id} inputSize="sm" aria-describedby={`${id}-text`}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={ANY_BLOCK}>{t('inspector.wait.anySubTicket')}</SelectItem>
                    {splitters.map((one) => (
                        <SelectItem key={one.id} value={one.id}>
                            {one.title}
                        </SelectItem>
                    ))}
                    {node.subTicketsFrom !== null &&
                        !splitters.some(({ id: nodeId }) => nodeId === node.subTicketsFrom) && (
                            <SelectItem value={node.subTicketsFrom}>
                                {t('inspector.wait.missingBlock')}
                            </SelectItem>
                        )}
                </SelectContent>
            </Select>
            <p id={`${id}-text`} className="text-small text-muted-foreground">
                {t('inspector.wait.subTicketsFromText')}
            </p>
        </div>
    );
}

/** CI: the workflows waited for, how often Landed looks, and the token for the GitHub API. */
function CiFields({
    node,
    readOnly,
    set,
}: {
    readonly node: WaitNode;
    readonly readOnly: boolean;
    readonly set: (change: Partial<WaitNode>) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const [typed, setTyped] = useState(node.workflows.join(', '));
    return (
        <>
            <Field
                label={t('inspector.wait.workflows')}
                description={t('inspector.wait.workflowsText')}
            >
                <Input
                    inputSize="sm"
                    value={typed}
                    readOnly={readOnly}
                    placeholder={t('inspector.wait.allWorkflows')}
                    onChange={(event) => {
                        setTyped(event.target.value);
                        set({
                            workflows: [
                                ...new Set(
                                    event.target.value
                                        .split(',')
                                        .map((name) => name.trim())
                                        .filter((name) => name !== ''),
                                ),
                            ].slice(0, MAX_PIPELINE_LIST_LENGTH),
                        });
                    }}
                />
            </Field>
            <Field label={t('inspector.wait.poll')} description={t('inspector.wait.pollText')}>
                <Input
                    inputSize="sm"
                    type="number"
                    min={MIN_WAIT_POLL_SECONDS}
                    max={3600}
                    value={node.pollSeconds}
                    readOnly={readOnly}
                    onChange={(event) =>
                        set({
                            pollSeconds: Math.min(
                                3600,
                                Math.max(
                                    MIN_WAIT_POLL_SECONDS,
                                    Math.round(Number(event.target.value) || 0),
                                ),
                            ),
                        })
                    }
                />
            </Field>
            <Field
                label={t('inspector.push.tokenSecret')}
                description={t('inspector.wait.tokenSecretText')}
            >
                <Input
                    inputSize="sm"
                    value={node.tokenSecret}
                    maxLength={64}
                    spellCheck={false}
                    readOnly={readOnly}
                    className="font-mono"
                    onChange={(event) => set({ tokenSecret: secretNameOf(event.target.value) })}
                />
            </Field>
        </>
    );
}

/**
 * Webhook: its URL and secret (made, shown and replaced through the API), a note that CI must
 * reach Landed, where the payload names the ticket, the outputs with their conditions, and the
 * fields read from the payload.
 */
function WebhookFields({
    node,
    readOnly,
    place,
    onWait,
}: {
    readonly node: WaitNode;
    readonly readOnly: boolean;
    readonly place: WaitHookPlace | undefined;
    readonly onWait: WaitChange;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const create = useCreateWaitHook(place?.workspaceId ?? '', place?.projectId ?? '');
    const reveal = useRevealWaitHook(place?.workspaceId ?? '', place?.projectId ?? '');
    const [shown, setShown] = useState<WaitHook | null>(null);
    const branchesId = useId();
    const fieldsId = useId();
    const url =
        node.hookToken === null
            ? null
            : `${window.location.origin}${WAIT_HOOK_PATH}${node.hookToken}`;
    const secret = shown !== null && shown.token === node.hookToken ? shown.secret : null;
    const local = /^(localhost|127\.|\[::1\])/.test(window.location.hostname);

    const makeHook = () => {
        if (place === undefined) return;
        create.mutate(undefined, {
            onSuccess: (hook) => {
                setShown(hook);
                onWait((one) => ({ ...one, hookToken: hook.token }));
            },
        });
    };
    const updateBranch = (index: number, change: Partial<WaitHookBranch>) =>
        onWait((one) => ({
            ...one,
            branches: one.branches.map((branch, at) =>
                at === index ? { ...branch, ...change } : branch,
            ),
        }));
    const renameBranch = (index: number, label: string) => {
        const old = node.branches[index];
        if (old === undefined) return;
        const taken = new Set([
            ...node.branches.filter((_, at) => at !== index).map(({ key }) => key),
            'failed',
            WAIT_OUTPUT_TIMED_OUT,
        ]);
        const key = uniqueKey(keyOf(label || 'output'), taken);
        onWait(
            (one) => ({
                ...one,
                branches: one.branches.map((branch, at) =>
                    at === index ? { ...branch, label, key } : branch,
                ),
            }),
            new Map([[old.key, key]]),
        );
    };

    return (
        <>
            <section className="flex flex-col gap-2 rounded-box border border-line p-2.5">
                <h3 className="text-[0.8125rem] font-semibold">{t('inspector.wait.hook')}</h3>
                {url === null ? (
                    <p className="text-small text-muted-foreground">{t('inspector.wait.noHook')}</p>
                ) : (
                    <div className="flex items-center gap-1.5">
                        <code className="min-w-0 flex-1 truncate rounded-[6px] bg-surface px-1.5 py-1 font-mono text-[0.6875rem]">
                            {url}
                        </code>
                        <CopyButton text={url} label={t('inspector.wait.copyUrl')} />
                    </div>
                )}
                {secret !== null && (
                    <div className="flex items-center gap-1.5">
                        <code className="min-w-0 flex-1 truncate rounded-[6px] bg-surface px-1.5 py-1 font-mono text-[0.6875rem]">
                            {secret}
                        </code>
                        <CopyButton text={secret} label={t('inspector.wait.copySecret')} />
                    </div>
                )}
                {!readOnly && place !== undefined && (
                    <div className="flex flex-wrap gap-1.5">
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={create.isPending}
                            onClick={makeHook}
                        >
                            {url === null
                                ? t('inspector.wait.makeHook')
                                : t('inspector.wait.regenerate')}
                        </Button>
                        {url !== null && secret === null && node.hookToken !== null && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={reveal.isPending}
                                onClick={() => {
                                    if (node.hookToken === null) return;
                                    reveal.mutate(node.hookToken, { onSuccess: setShown });
                                }}
                            >
                                {t('inspector.wait.showSecret')}
                            </Button>
                        )}
                    </div>
                )}
                {(create.isError || reveal.isError) && (
                    <p role="alert" className="text-small text-err-text">
                        {t('inspector.wait.hookFailed')}
                    </p>
                )}
                <p className="text-small text-muted-foreground">
                    {t('inspector.wait.signText', { header: WAIT_HOOK_SIGNATURE_HEADER })}
                </p>
                {url !== null && secret !== null && (
                    <p className="text-small text-muted-foreground">
                        {t('inspector.wait.saveText')}
                    </p>
                )}
            </section>
            <Alert variant={local ? 'warn' : 'info'}>
                <AlertDescription>{t('inspector.wait.reachable')}</AlertDescription>
            </Alert>
            <Field
                label={t('inspector.wait.matchPath')}
                description={t('inspector.wait.matchPathText')}
            >
                <Input
                    inputSize="sm"
                    value={node.matchPath}
                    maxLength={200}
                    spellCheck={false}
                    readOnly={readOnly}
                    className="font-mono"
                    onChange={(event) =>
                        onWait((one) => ({ ...one, matchPath: event.target.value }))
                    }
                />
            </Field>
            <section aria-labelledby={branchesId} className="flex flex-col gap-2">
                <h3 id={branchesId} className="text-[0.8125rem] font-semibold">
                    {t('inspector.wait.branches')}
                </h3>
                <p className="text-small text-muted-foreground">
                    {t('inspector.wait.branchesText')}
                </p>
                {node.branches.map((branch, index) => (
                    <div
                        key={index}
                        className="flex flex-col gap-1.5 rounded-box border border-line p-2"
                    >
                        <div className="flex items-center gap-1.5">
                            <Input
                                inputSize="sm"
                                value={branch.label}
                                maxLength={40}
                                readOnly={readOnly}
                                aria-label={t('inspector.branchLabel', { index: index + 1 })}
                                onChange={(event) => renameBranch(index, event.target.value)}
                            />
                            {!readOnly && node.branches.length > 1 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="size-7 flex-none p-0 text-muted-foreground"
                                    aria-label={t('inspector.removeBranch', { name: branch.label })}
                                    onClick={() =>
                                        onWait((one) => ({
                                            ...one,
                                            branches: one.branches.filter((_, at) => at !== index),
                                        }))
                                    }
                                >
                                    <X aria-hidden="true" />
                                </Button>
                            )}
                        </div>
                        <Input
                            inputSize="sm"
                            value={branch.expression}
                            maxLength={500}
                            spellCheck={false}
                            readOnly={readOnly}
                            placeholder='$.conclusion == "success"'
                            className="font-mono"
                            aria-label={t('inspector.branchExpression', { name: branch.label })}
                            onChange={(event) =>
                                updateBranch(index, { expression: event.target.value })
                            }
                        />
                    </div>
                ))}
                {!readOnly && node.branches.length < MAX_PIPELINE_LIST_LENGTH && (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="self-start"
                        onClick={() => {
                            const label = t('inspector.newOutput');
                            const taken = new Set([
                                ...node.branches.map(({ key }) => key),
                                'failed',
                                WAIT_OUTPUT_TIMED_OUT,
                            ]);
                            onWait((one) => ({
                                ...one,
                                branches: [
                                    ...one.branches,
                                    { key: uniqueKey(keyOf(label), taken), label, expression: '' },
                                ],
                            }));
                        }}
                    >
                        <Plus aria-hidden="true" />
                        {t('inspector.addBranch')}
                    </Button>
                )}
            </section>
            <section aria-labelledby={fieldsId} className="flex flex-col gap-2">
                <h3 id={fieldsId} className="text-[0.8125rem] font-semibold">
                    {t('inspector.wait.fields')}
                </h3>
                <p className="text-small text-muted-foreground">{t('inspector.wait.fieldsText')}</p>
                {node.fields.map((field, index) => (
                    <div key={index} className="flex items-center gap-1.5">
                        <Input
                            inputSize="sm"
                            value={field.name}
                            maxLength={40}
                            spellCheck={false}
                            readOnly={readOnly}
                            className="w-24 flex-none font-mono"
                            aria-label={t('inspector.wait.fieldName', { index: index + 1 })}
                            onChange={(event) =>
                                onWait((one) => ({
                                    ...one,
                                    fields: one.fields.map((other, at) =>
                                        at === index
                                            ? { ...other, name: event.target.value }
                                            : other,
                                    ),
                                }))
                            }
                        />
                        <Input
                            inputSize="sm"
                            value={field.path}
                            maxLength={200}
                            spellCheck={false}
                            readOnly={readOnly}
                            placeholder="$.run.url"
                            className="font-mono"
                            aria-label={t('inspector.wait.fieldPath', { index: index + 1 })}
                            onChange={(event) =>
                                onWait((one) => ({
                                    ...one,
                                    fields: one.fields.map((other, at) =>
                                        at === index
                                            ? { ...other, path: event.target.value }
                                            : other,
                                    ),
                                }))
                            }
                        />
                        {!readOnly && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="size-7 flex-none p-0 text-muted-foreground"
                                aria-label={t('inspector.wait.removeField', { index: index + 1 })}
                                onClick={() =>
                                    onWait((one) => ({
                                        ...one,
                                        fields: one.fields.filter((_, at) => at !== index),
                                    }))
                                }
                            >
                                <X aria-hidden="true" />
                            </Button>
                        )}
                    </div>
                ))}
                {!readOnly && node.fields.length < MAX_PIPELINE_LIST_LENGTH && (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="self-start"
                        onClick={() =>
                            onWait((one) => ({
                                ...one,
                                fields: [
                                    ...one.fields,
                                    { name: `field_${one.fields.length + 1}`, path: '$.' },
                                ],
                            }))
                        }
                    >
                        <Plus aria-hidden="true" />
                        {t('inspector.addField')}
                    </Button>
                )}
            </section>
        </>
    );
}
