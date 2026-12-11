import { useQuery } from '@tanstack/react-query';
import { Button, Spinner } from '@landed/design-system';
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { MessageSquare, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { chatQueries, formatCost } from '../../../entities/chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { useDeleteConversation } from '../api/chat.mutations';

export interface ChatHistoryProps {
    readonly workspaceId: string;
    readonly currentId: string | null;
    readonly onOpen: (conversationId: string) => void;
    readonly onDeleted: (conversationId: string) => void;
}

/** The person's own conversations, the last one used first: open one, or delete it. */
export function ChatHistory({ workspaceId, currentId, onOpen, onDeleted }: ChatHistoryProps) {
    const { t, i18n } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const headingId = useId();
    // Costs change as answers finish: read the list again each time it is shown.
    const query = useQuery({ ...chatQueries.list(api, workspaceId), refetchOnMount: 'always' });
    const remove = useDeleteConversation(workspaceId);
    const dates = new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });

    if (query.isPending) {
        return (
            <p className="flex items-center gap-2 px-4 py-4 text-small text-muted-foreground">
                <Spinner className="size-3.5" />
                {t('history.loading')}
            </p>
        );
    }
    if (query.isError) {
        return (
            <p role="alert" className="px-4 py-4 text-small text-err-text">
                {t('history.notLoaded')}
            </p>
        );
    }
    const conversations = query.data.conversations;
    return (
        <section aria-labelledby={headingId} className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
            <h3 id={headingId} className="sr-only">
                {t('history.title')}
            </h3>
            {conversations.length === 0 ? (
                <p className="px-2 text-small text-muted-foreground">{t('history.empty')}</p>
            ) : (
                <ul className="grid gap-0.5">
                    {conversations.map((conversation) => (
                        <li key={conversation.id} className="group flex items-center gap-1">
                            <button
                                type="button"
                                onClick={() => onOpen(conversation.id)}
                                aria-current={conversation.id === currentId ? 'true' : undefined}
                                className="flex min-w-0 flex-1 items-start gap-2 rounded-ctl px-2 py-1.5 text-start outline-none hover:bg-active-bg focus-visible:shadow-focus aria-[current]:bg-active-bg"
                            >
                                <MessageSquare
                                    aria-hidden="true"
                                    className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                                />
                                <span className="grid min-w-0">
                                    <span className="truncate text-small font-medium">
                                        {conversation.title}
                                    </span>
                                    <span className="text-caption text-muted-foreground">
                                        {dates.format(new Date(conversation.updatedAt))} ·{' '}
                                        {formatCost(conversation.costUsd)}
                                    </span>
                                </span>
                            </button>
                            <Button
                                variant="ghost"
                                size="sm"
                                aria-label={t('history.delete', { title: conversation.title })}
                                disabled={remove.isPending}
                                onClick={() =>
                                    remove.mutate(conversation.id, {
                                        onSuccess: () => {
                                            announce(t('history.deleted'), { snackbar: 'ok' });
                                            onDeleted(conversation.id);
                                        },
                                        onError: () =>
                                            announce(t('history.notDeleted'), { snackbar: 'err' }),
                                    })
                                }
                            >
                                <Trash2 aria-hidden="true" />
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
