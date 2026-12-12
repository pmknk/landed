import type { AgentChatAgent } from '@landed/contracts';
import { Bot } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

/** The agent of a chat as a chip: "Researcher · Opus". */
export function AgentChip({ agent }: { readonly agent: AgentChatAgent }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <span className="inline-flex max-w-full items-center gap-1 rounded-sm bg-info-bg px-1.5 py-0.5 text-[0.8125rem] whitespace-nowrap text-info-text">
            <Bot aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">
                {t('chats.agentChip', { name: agent.name, model: t(`chats.model.${agent.model}`) })}
            </span>
        </span>
    );
}

/** A project as a chip: "web-app". */
export function ProjectChip({ name }: { readonly name: string }) {
    return (
        <span className="inline-flex max-w-full items-center gap-1 rounded-sm bg-muted-bg px-1.5 py-0.5 text-[0.8125rem] whitespace-nowrap text-text-2">
            <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-current opacity-60"
            />
            <span className="truncate">{name}</span>
        </span>
    );
}
