// @landed/web-assistant: what the app's routes may import from the assistant package — the
// "Ask AI" dock of the workspace frame, its limits in the workspace settings, the Chats pages
// (a chat with an agent), and the chat entities.
export { useAskAiDock } from './widgets/ask-ai';
export { ChatSettingsSection, type ChatSettingsSectionProps } from './features/chat-settings';
export { ChatsPage, type ChatsPageProps } from './pages/chats';
export { NewChatPage, type NewAgentDialogSlotProps, type NewChatPageProps } from './pages/new-chat';
export {
    AgentChatPage,
    type AgentChatPageProps,
    type ChatTicketSlotProps,
    type TicketPrefillFromChat,
} from './pages/agent-chat';
export { CHAT_QUERY_ROOT, chatQueries, formatCost } from './entities/chat';
export {
    AGENT_CHAT_QUERY_ROOT,
    AgentChatStatusBadge,
    agentChatQueries,
    useChatsBadge,
    type AgentChatStatusBadgeProps,
} from './entities/agent-chat';
export { ASSISTANT_NAMESPACE, assistantMessages } from './shared/i18n/assistant-messages';
export { ConductorStartPage, type ConductorStartPageProps } from './pages/conductor-start';
export { ConductorSessionPage, type ConductorSessionPageProps } from './pages/conductor-session';
export type { ConductorLogSlots } from './widgets/conductor';
export {
    conductorHref,
    conductorQueries,
    openConductor,
    OpenInConductorButton,
    useConductorBadge,
    useSaveConductorTypes,
    type OpenInConductorButtonProps,
} from './entities/conductor';
export { ConductorTypesSection, type ConductorTypesSectionProps } from './features/conductor-types';
