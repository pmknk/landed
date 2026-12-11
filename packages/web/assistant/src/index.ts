// @landed/web-assistant: what the app's routes may import from the assistant package — the
// "Ask AI" dock of the workspace frame, its limits in the workspace settings, and the chat
// entity.
export { useAskAiDock } from './widgets/ask-ai';
export { ChatSettingsSection, type ChatSettingsSectionProps } from './features/chat-settings';
export { CHAT_QUERY_ROOT, chatQueries, formatCost } from './entities/chat';
export { ASSISTANT_NAMESPACE, assistantMessages } from './shared/i18n/assistant-messages';
