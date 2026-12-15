import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    ChatConversation as ChatConversationSchema,
    isServerApplied,
    type ChatConversation,
    type ChatSuggestion,
    type Role,
} from '@landed/contracts';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    Progress,
    Spinner,
    enter,
    useArrivals,
} from '@landed/design-system';
import { repositoryQueries } from '@landed/web-projects';
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { ShieldAlert, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { CHAT_QUERY_ROOT, conversationPath } from '../../../entities/chat';
import { needsConfirmation, usePersonalChatSettings, useProposalMutations } from '../api/proposals';
import { applyCardOnly, cardOnlyTarget, isCardOnly } from '../api/create-item';
import { agentFileNameOf, agentPathOf, skillPathOf } from '../model/create-item';
import { chainOf } from '../model/chain';
import { ProposalActionsContext, type ProposalActions } from '../model/proposal-actions';
import { SuggestionCard } from './SuggestionCard';

/** Suggestions auto-apply already tried, so a failure is not tried again on every poll. */
const autoTried = new Set<string>();
/** How many tried suggestions are remembered; the oldest are forgotten past it. */
const MAX_AUTO_TRIED = 1_000;

/** Remembers that auto-apply tried `id`, keeping the set bounded. */
function markAutoTried(id: string): void {
    autoTried.add(id);
    for (const oldest of autoTried) {
        if (autoTried.size <= MAX_AUTO_TRIED) break;
        autoTried.delete(oldest);
    }
}

/** Whether a suggestion waits to be applied. */
const pending = (one: ChatSuggestion): boolean => !one.applied && !one.dismissed;

export interface ChangeSetProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly messageId: string;
    readonly suggestions: readonly ChatSuggestion[];
    readonly role: Role | undefined;
    /** The answer is over: auto-apply may run. */
    readonly over: boolean;
    /** Whether the person's "apply small safe changes" may apply them; Conductor never does. */
    readonly autoApply?: boolean;
}

/**
 * An answer's proposals as one change set: "N changes · Apply all · Dismiss" (applied in order
 * by the API; it stops at the first that fails and puts back what it applied before), Undo all,
 * the cards (numbered when they depend on each other), and the second confirm, with each
 * warning, before anything that widens access, deletes, starts, stops or re-runs work. With
 * "Apply small safe changes without asking" on, the safe ones apply by themselves once the
 * answer is over.
 */
export function ChangeSet({
    workspaceId,
    conversationId,
    messageId,
    suggestions,
    role,
    over,
    autoApply = true,
}: ChangeSetProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const announce = useAnnounce();
    const { apply, undo } = useProposalMutations({ workspaceId, conversationId, messageId });
    const settings = usePersonalChatSettings(workspaceId);
    const [asking, setAsking] = useState<{
        ids: readonly string[];
        warnings: readonly { title: string; text: string }[];
        resolve: (go: boolean) => void;
    } | null>(null);
    const chain = chainOf(suggestions);
    const byId = useMemo(() => new Map(suggestions.map((one) => [one.id, one])), [suggestions]);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const [cardBusy, setCardBusy] = useState(false);

    /** Throws the error the API recorded on one of `ids`, if it recorded one. */
    const failedIn = (conversation: ChatConversation, ids: readonly string[]) => {
        const message = conversation.messages.find(({ id }) => id === messageId);
        const failed = message?.suggestions.find(
            (one) => ids.includes(one.id) && one.error !== null,
        );
        if (failed?.error) throw new Error(failed.error);
    };

    const confirmFirst = (ids: readonly string[]): Promise<boolean> => {
        const warnings = ids.flatMap((id) => {
            const one = byId.get(id);
            return one?.meta?.confirm != null ? [{ title: one.title, text: one.meta.confirm }] : [];
        });
        if (warnings.length === 0) return Promise.resolve(true);
        return new Promise((resolve) => setAsking({ ids, warnings, resolve }));
    };

    const actions: ProposalActions = {
        messageId,
        busy: apply.isPending || undo.isPending || cardBusy,
        apply: async (ids) => {
            const go = await confirmFirst(ids);
            if (!go) throw new Error('cancelled');
            try {
                const conversation = await apply.mutateAsync({
                    suggestionIds: [...ids],
                    confirmed: true,
                });
                failedIn(conversation, ids);
            } catch (error) {
                if (needsConfirmation(error)) announce(t('proposal.confirmAgain'));
                throw error;
            }
        },
        undo: async (ids) => {
            const conversation = await undo.mutateAsync([...ids]);
            failedIn(conversation, ids);
        },
    };

    const toApply = suggestions.filter(
        (one) =>
            pending(one) &&
            (isServerApplied(one) || isCardOnly(one)) &&
            (one.meta?.blocked ?? null) === null,
    );
    const toUndo = suggestions.filter((one) => one.applied && !one.undone && one.canUndo);
    const toDismiss = suggestions.filter(pending);

    /**
     * Applies the pending steps in order: the API applies runs of its own kinds (each run at
     * once, as the person); a repository's or a machine's skill or agent is written from here
     * as its card would, after the same confirm, and what it made is kept for later steps.
     */
    const applyAll = async () => {
        const workerList = (workers.data?.workers ?? []).map((worker) => ({
            ...worker,
            online: isOnline(worker),
        }));
        const repositoryList = repositories.data?.repositories ?? [];
        const cardOnly = toApply.filter(isCardOnly);
        const targets = new Map(
            cardOnly.map((one) => [one.id, cardOnlyTarget(one, workerList, repositoryList)]),
        );
        const unplaced = cardOnly.find((one) => targets.get(one.id) === null);
        if (unplaced !== undefined) {
            announce(t('changeSet.noPlace', { title: unplaced.title }), { snackbar: 'err' });
            return;
        }
        // The same extra confirm as the cards: writing files into a repository or onto a machine.
        const fileWarnings = cardOnly.map((one) => {
            const target = targets.get(one.id);
            const worker = workerList.find(({ id }) => id === target?.workerId)?.name ?? '';
            const path =
                one.kind === 'createSkill'
                    ? skillPathOf(one.place, one.name)
                    : agentPathOf(one.place, one.name);
            return {
                title: one.title,
                text:
                    one.meta?.confirm ??
                    t(
                        one.place === 'machine'
                            ? 'changeSet.writesMachine'
                            : 'changeSet.writesRepo',
                        {
                            path: path ?? '',
                            worker,
                        },
                    ),
            };
        });
        const serverIds = toApply.filter((one) => !isCardOnly(one)).map(({ id }) => id);
        const serverWarnings = serverIds.flatMap((id) => {
            const one = byId.get(id);
            return one?.meta?.confirm != null ? [{ title: one.title, text: one.meta.confirm }] : [];
        });
        const warnings = [...fileWarnings, ...serverWarnings];
        if (warnings.length > 0) {
            const go = await new Promise<boolean>((resolve) =>
                setAsking({ ids: toApply.map(({ id }) => id), warnings, resolve }),
            );
            if (!go) return;
        }
        setCardBusy(true);
        try {
            /** Skill refs made in this run, by the folder they got. */
            const madeSkills = new Map<string, string>();
            for (const one of suggestions) {
                if (one.kind === 'createSkill' && one.ref !== null)
                    madeSkills.set(one.ref, one.name);
            }
            for (const made of chain.steps.values()) {
                for (const used of made.uses) {
                    if (used.kind === 'createSkill' && used.result?.name) {
                        madeSkills.set(used.ref, used.result.name);
                    }
                }
            }
            let batch: string[] = [];
            const flush = async () => {
                if (batch.length === 0) return;
                const ids = batch;
                batch = [];
                const conversation = await apply.mutateAsync({
                    suggestionIds: ids,
                    confirmed: true,
                });
                failedIn(conversation, ids);
            };
            for (const one of toApply) {
                if (!isCardOnly(one)) {
                    batch.push(one.id);
                    continue;
                }
                await flush();
                const target = targets.get(one.id);
                if (target === null || target === undefined) continue;
                const name = one.kind === 'createSkill' ? one.name : agentFileNameOf(one.name);
                const result = await applyCardOnly(
                    api,
                    { workspaceId, conversationId },
                    one,
                    target,
                    madeSkills,
                    {
                        title: t(
                            one.kind === 'createSkill'
                                ? 'suggestion.create.commitSkill'
                                : 'suggestion.create.commitAgent',
                            { name },
                        ),
                        body: t('suggestion.create.prBody'),
                    },
                );
                if (one.kind === 'createSkill' && one.ref !== null && result.name !== null) {
                    madeSkills.set(one.ref, result.name);
                }
                await queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT });
            }
            await flush();
            announce(t('changeSet.appliedAnnounce'), { snackbar: 'ok' });
        } catch (error) {
            if (needsConfirmation(error)) announce(t('proposal.confirmAgain'));
            else announce(t('changeSet.failedAnnounce'), { snackbar: 'err' });
        } finally {
            setCardBusy(false);
            await queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT });
        }
    };
    const undoAll = async () => {
        try {
            await actions.undo(toUndo.map(({ id }) => id).reverse());
            announce(t('changeSet.undoneAnnounce'), { snackbar: 'ok' });
        } catch {
            announce(t('changeSet.failedAnnounce'), { snackbar: 'err' });
        }
    };

    // Auto-apply: the safe ones, once the answer is over, when the person turned it on.
    const autoOn = settings.query.data?.autoApplySafe === true;
    const autoIds = suggestions
        .filter(
            (one) =>
                pending(one) &&
                !one.undone &&
                one.error === null &&
                one.meta?.safe === true &&
                (one.meta.blocked ?? null) === null &&
                !autoTried.has(one.id),
        )
        .map(({ id }) => id);
    const autoKey = autoIds.join(',');
    const applyRef = useRef(apply);
    applyRef.current = apply;
    useEffect(() => {
        if (!over || !autoApply || !autoOn || autoKey === '') return;
        const ids = autoKey.split(',');
        ids.forEach(markAutoTried);
        void applyRef.current
            .mutateAsync({ suggestionIds: ids, auto: true })
            .then(() => announce(t('changeSet.autoAnnounce', { count: ids.length })))
            .catch(() => undefined);
    }, [over, autoApply, autoOn, autoKey, announce, t]);

    const cards = suggestions.map((suggestion) => (
        <SuggestionCard
            key={suggestion.id}
            workspaceId={workspaceId}
            conversationId={conversationId}
            suggestion={suggestion}
            role={role}
            step={chain.steps.get(suggestion.id)}
        />
    ));
    // A card proposed while the answer is on screen slides in; the ones the panel opened with
    // do not.
    const isNew = useArrivals(suggestions.map(({ id }) => id));
    const appliedCount = suggestions.filter((one) => one.applied && !one.undone).length;
    const several = suggestions.length > 1;

    return (
        <ProposalActionsContext.Provider value={actions}>
            <section aria-label={t('changeSet.label')} className="grid gap-2">
                {several && (
                    <div className="grid gap-2 rounded-ctl border border-line bg-background px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2 text-small">
                            <p className="me-auto font-semibold">
                                {t('changeSet.count', { count: suggestions.length })}
                            </p>
                            {toDismiss.length > 0 && (
                                <DismissAll
                                    workspaceId={workspaceId}
                                    conversationId={conversationId}
                                    ids={toDismiss.map(({ id }) => id)}
                                />
                            )}
                            {toUndo.length > 0 && (
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => void undoAll()}
                                    disabled={actions.busy}
                                >
                                    {undo.isPending ? (
                                        <Spinner className="size-3.5" />
                                    ) : (
                                        <Undo2 aria-hidden="true" />
                                    )}
                                    {t('changeSet.undoAll')}
                                </Button>
                            )}
                            {toApply.length > 0 && (
                                <Button
                                    size="sm"
                                    onClick={() => void applyAll()}
                                    disabled={actions.busy || !over}
                                >
                                    {(apply.isPending || cardBusy) && (
                                        <Spinner className="size-3.5" />
                                    )}
                                    {t('changeSet.applyAll', { count: toApply.length })}
                                </Button>
                            )}
                        </div>
                        <Progress
                            tone={appliedCount === suggestions.length ? 'ok' : 'default'}
                            label={t('changeSet.label')}
                            valueText={t('chain.progress', {
                                applied: appliedCount,
                                total: suggestions.length,
                            })}
                            value={appliedCount}
                            max={suggestions.length}
                        />
                    </div>
                )}
                {several ? (
                    <ol className="grid gap-2">
                        {cards.map((card) => (
                            <li key={card.key} {...enter(isNew(String(card.key)))}>
                                {card}
                            </li>
                        ))}
                    </ol>
                ) : (
                    <div className="grid gap-2">
                        {cards.map((card) => (
                            <div key={card.key} {...enter(isNew(String(card.key)))}>
                                {card}
                            </div>
                        ))}
                    </div>
                )}
            </section>
            <AlertDialog
                open={asking !== null}
                onOpenChange={(open) => {
                    if (!open && asking !== null) {
                        asking.resolve(false);
                        setAsking(null);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            <span className="flex items-center gap-2">
                                <ShieldAlert aria-hidden="true" className="size-4 text-warn-text" />
                                {t('confirm.title', { count: asking?.warnings.length ?? 0 })}
                            </span>
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('confirm.description')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <ul className="grid gap-2 text-small">
                        {asking?.warnings.map((warning) => (
                            <li
                                key={warning.title}
                                className="rounded-sm bg-warn-bg px-2 py-1.5 text-warn-text"
                            >
                                <strong className="block">{warning.title}</strong>
                                {warning.text}
                            </li>
                        ))}
                    </ul>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('confirm.cancel')}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                asking?.resolve(true);
                                setAsking(null);
                            }}
                        >
                            {t('confirm.go', { count: asking?.ids.length ?? 0 })}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </ProposalActionsContext.Provider>
    );
}

/** Dismisses every pending proposal of the answer. */
function DismissAll({
    workspaceId,
    conversationId,
    ids,
}: {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly ids: readonly string[];
}): ReactNode {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const [busy, setBusy] = useState(false);
    const dismissAll = useDismissMany(workspaceId, conversationId);
    return (
        <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
                setBusy(true);
                void dismissAll(ids).finally(() => setBusy(false));
            }}
        >
            {t('changeSet.dismiss')}
        </Button>
    );
}

/** Dismisses several suggestions, one call each. */
function useDismissMany(workspaceId: string, conversationId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return async (ids: readonly string[]) => {
        for (const id of ids) {
            await api.post(
                `${conversationPath(workspaceId, conversationId)}/suggestions/${encodeURIComponent(id)}/dismissed`,
                {},
                ChatConversationSchema,
            );
        }
        await queryClient.invalidateQueries({ queryKey: CHAT_QUERY_ROOT });
    };
}
