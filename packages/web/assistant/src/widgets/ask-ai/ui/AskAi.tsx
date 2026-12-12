import type { Role } from '@landed/contracts';
import { Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAskAiRequest } from '@landed/web-shell';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { clampSize, type DockSide, type DockState } from '../model/dock-state';
import { AskAiPanel } from './AskAiPanel';

export interface AskAiProps {
    readonly workspaceId: string;
    readonly role: Role | undefined;
    readonly state: DockState;
    readonly change: (update: (current: DockState) => DockState) => void;
}

/**
 * "Ask AI": a floating button at the bottom right of the workspace frame that opens the docked
 * panel; closing the panel gives the focus back to the button.
 */
export function AskAi({ workspaceId, role, state, change }: AskAiProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const button = useRef<HTMLButtonElement>(null);
    const returnFocus = useRef(false);
    const request = useAskAiRequest();

    // A page asked a question ("Analyze with AI"): the panel opens and sends it.
    useEffect(() => {
        if (request !== null && !state.open) change((current) => ({ ...current, open: true }));
    }, [request, state.open, change]);

    useEffect(() => {
        if (state.open || !returnFocus.current) return;
        returnFocus.current = false;
        button.current?.focus();
    }, [state.open]);

    const onConversation = useCallback(
        (conversationId: string | null) => change((current) => ({ ...current, conversationId })),
        [change],
    );
    const onResize = useCallback(
        (size: number) =>
            change((current) => ({
                ...current,
                sizes: { ...current.sizes, [current.side]: size },
            })),
        [change],
    );
    const onSide = useCallback(
        (side: DockSide) => change((current) => ({ ...current, side })),
        [change],
    );
    const onClose = useCallback(() => {
        returnFocus.current = true;
        change((current) => ({ ...current, open: false }));
    }, [change]);

    if (state.open) {
        return (
            <AskAiPanel
                workspaceId={workspaceId}
                role={role}
                side={state.side}
                size={clampSize(state.side, state.sizes[state.side])}
                conversationId={state.conversationId}
                onConversation={onConversation}
                onResize={onResize}
                onSide={onSide}
                onClose={onClose}
            />
        );
    }
    return (
        <button
            ref={button}
            type="button"
            onClick={() => change((current) => ({ ...current, open: true }))}
            className="fixed end-5 bottom-5 z-40 inline-flex h-11 items-center gap-2 rounded-full bg-primary ps-4 pe-5 text-body font-semibold text-primary-foreground shadow-lift outline-none hover:bg-primary-hover focus-visible:shadow-focus"
        >
            <Sparkles aria-hidden="true" className="size-4" />
            {t('button.label')}
        </button>
    );
}
