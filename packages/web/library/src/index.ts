// @landed/web-library: what the app's routes may import from the library package — the Agents
// and Skills pages and their editors, the agent and skill entities, and the package's messages.
export { AgentEditorPage, type AgentEditorPageProps } from './pages/agent-editor';
export { AgentsPage, type AgentsPageProps } from './pages/agents';
export { SkillEditorPage, type SkillEditorPageProps } from './pages/skill-editor';
export { SkillsPage, type SkillsPageProps } from './pages/skills';
export { AgentIcon, agentQueries, type AgentIconProps } from './entities/agent';
export { SkillIcon, skillQueries, type SkillIconProps } from './entities/skill';
export { LIBRARY_NAMESPACE, libraryMessages } from './shared/i18n/library-messages';
