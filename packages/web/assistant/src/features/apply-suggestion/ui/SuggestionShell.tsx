import { Link } from '@tanstack/react-router';
import type { ChatSuggestion } from '@landed/contracts';
import { Badge, Button, Spinner } from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Check, Link2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { useDismissSuggestion } from '../api/apply-suggestion';
import type { ChainStep } from '../model/chain';

export interface SuggestionShellProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly suggestion: ChatSuggestion;
    readonly titleId: string;
    readonly icon: ReactNode;
    /** Where the title leads; plain text without it (an item not made yet). */
    readonly to?: string;
    readonly step: ChainStep | undefined;
    readonly done: boolean;
    readonly children: ReactNode;
    /** The buttons, shown while the suggestion is not done. */
    readonly footer?: ReactNode;
}

/**
 * The frame of a suggestion card that makes something or opens an editor: its kind (and step
 * of the chain), its title, why, its body, what it waits for, and the footer with Dismiss.
 */
export function SuggestionShell({
    workspaceId,
    conversationId,
    suggestion,
    titleId,
    icon,
    to,
    step,
    done,
    children,
    footer,
}: SuggestionShellProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const announce = useAnnounce();
    const dismiss = useDismissSuggestion({
        workspaceId,
        conversationId,
        suggestionId: suggestion.id,
    });
    const onDismiss = async () => {
        try {
            await dismiss.mutateAsync();
            announce(t('suggestion.dismissedAnnounce'));
        } catch {
            announce(t('suggestion.dismissFailed'), { snackbar: 'err' });
        }
    };
    const kind = t(`suggestion.kind.${suggestion.kind}`);
    return (
        <article
            aria-labelledby={titleId}
            className="grid gap-2.5 rounded-ctl border border-line-2 bg-raised p-3 text-small"
        >
            <header className="flex min-w-0 items-start gap-2">
                {step?.number != null && (
                    <span
                        aria-hidden="true"
                        className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold ${
                            done ? 'bg-ok-bg text-ok-text' : 'bg-muted-bg text-text-2'
                        }`}
                    >
                        {done ? <Check className="size-3" /> : step.number}
                    </span>
                )}
                <span className="mt-0.5 text-muted-foreground [&>svg]:size-4">{icon}</span>
                <div className="min-w-0 flex-1">
                    <p className="text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
                        {step?.number != null
                            ? t('suggestion.kindStep', {
                                  kind,
                                  number: step.number,
                                  total: step.total,
                              })
                            : kind}
                    </p>
                    <h4 id={titleId} className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                        {to === undefined ? (
                            suggestion.title
                        ) : (
                            <Link to={to} className="text-foreground hover:underline">
                                {suggestion.title}
                            </Link>
                        )}
                    </h4>
                </div>
                {done && (
                    <Badge variant="ok">
                        <Check aria-hidden="true" className="size-3" />
                        {t('suggestion.appliedBadge')}
                    </Badge>
                )}
            </header>
            {suggestion.reason !== '' && <p className="text-text-2">{suggestion.reason}</p>}
            {children}
            {!done && step !== undefined && step.needs.length > 0 && (
                <ul className="grid gap-1">
                    {step.needs.map((made) => (
                        <li
                            key={made.ref}
                            className="flex items-center gap-1.5 rounded-sm bg-warn-bg px-2 py-1 text-warn-text"
                        >
                            <Link2 aria-hidden="true" className="size-3.5 shrink-0" />
                            {t('suggestion.needs', { name: made.name, step: made.step })}
                        </li>
                    ))}
                </ul>
            )}
            {!done && (
                <footer className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                        size="sm"
                        variant="ghost"
                        className="me-auto"
                        onClick={() => void onDismiss()}
                        disabled={dismiss.isPending}
                        aria-describedby={titleId}
                    >
                        {dismiss.isPending && <Spinner className="size-3.5" />}
                        {t('suggestion.dismiss')}
                    </Button>
                    {footer}
                </footer>
            )}
        </article>
    );
}

/** A dismissed suggestion: one folded line. */
export function DismissedSuggestion({ suggestion }: { readonly suggestion: ChatSuggestion }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <p className="rounded-ctl border border-dashed border-line px-3 py-1.5 text-small text-muted-foreground">
            {t('suggestion.dismissed', {
                kind: t(`suggestion.kind.${suggestion.kind}`),
                title: suggestion.title,
            })}
        </p>
    );
}
