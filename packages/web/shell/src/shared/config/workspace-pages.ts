// The workspace's own pages, the "Workspace" group of the workspace navigation, in the drawn
// order: each page's path and the `common` message that names it.

/** The paths of the workspace's pages. */
export const WorkspacePath = {
    Home: '/',
    // What waits on a person: questions and stuck tickets.
    Inbox: '/inbox',
    // Conversations with an agent: questions, research and code reading outside a ticket.
    Chats: '/chats',
    // Conductor: a Planner drives a ticket with a dynamic plan (its own full-screen view).
    Conductor: '/conductor/new',
    Projects: '/projects',
    // The roles pipeline steps run, the know-how they pick up, and the pieces pipelines and
    // agents call.
    Agents: '/agents',
    Skills: '/skills',
    // What every run of an agent should keep in mind: CLAUDE.md files and rules.
    Instructions: '/instructions',
    Blocks: '/blocks',
    // What the team and its agents found out and want later runs to know.
    Memory: '/memory',
    // Blocks run as one: a map of blocks a pipeline or another flow uses as a block.
    Flows: '/flows',
    // Whole MCP servers agents may use (all their tools, or some), with their tools listed.
    McpServers: '/mcp-servers',
    // Landed's own end-to-end tests, walked by agents in a real browser.
    Tests: '/tests',
    // The machines Landed reaches the code through.
    Workers: '/workers',
    // The Git repositories steps work in, and where each is on the workers.
    Repositories: '/repositories',
    // What Claude spent on the workers: tokens and API-equivalent cost of every run.
    Usage: '/usage',
    Settings: '/settings',
} as const;
export type WorkspacePath = (typeof WorkspacePath)[keyof typeof WorkspacePath];

/**
 * The groups of the "Workspace" navigation, in order: the everyday pages with no heading, then
 * the library agents are built from, then the workspace's setup. Each later group has a light
 * heading that folds it.
 */
export const NavigationGroup = { Main: 'main', Library: 'library', Setup: 'setup' } as const;
export type NavigationGroup = (typeof NavigationGroup)[keyof typeof NavigationGroup];

export const NAVIGATION_GROUPS = [
    { id: NavigationGroup.Main, label: null },
    { id: NavigationGroup.Library, label: 'workspaceNav.groups.library' },
    { id: NavigationGroup.Setup, label: 'workspaceNav.groups.setup' },
] as const satisfies ReadonlyArray<{
    id: NavigationGroup;
    label: `workspaceNav.groups.${string}` | null;
}>;

export const WORKSPACE_PAGES = [
    { path: WorkspacePath.Home, label: 'workspaceNav.home', group: NavigationGroup.Main },
    { path: WorkspacePath.Inbox, label: 'workspaceNav.inbox', group: NavigationGroup.Main },
    { path: WorkspacePath.Chats, label: 'workspaceNav.chats', group: NavigationGroup.Main },
    {
        path: WorkspacePath.Conductor,
        label: 'workspaceNav.conductor',
        group: NavigationGroup.Main,
    },
    { path: WorkspacePath.Agents, label: 'workspaceNav.agents', group: NavigationGroup.Library },
    { path: WorkspacePath.Skills, label: 'workspaceNav.skills', group: NavigationGroup.Library },
    {
        path: WorkspacePath.Instructions,
        label: 'workspaceNav.instructions',
        group: NavigationGroup.Library,
    },
    { path: WorkspacePath.Memory, label: 'workspaceNav.memory', group: NavigationGroup.Library },
    { path: WorkspacePath.Blocks, label: 'workspaceNav.blocks', group: NavigationGroup.Library },
    { path: WorkspacePath.Flows, label: 'workspaceNav.flows', group: NavigationGroup.Library },
    {
        path: WorkspacePath.McpServers,
        label: 'workspaceNav.mcpServers',
        group: NavigationGroup.Library,
    },
    { path: WorkspacePath.Tests, label: 'workspaceNav.tests', group: NavigationGroup.Library },
    { path: WorkspacePath.Projects, label: 'workspaceNav.projects', group: NavigationGroup.Setup },
    {
        path: WorkspacePath.Repositories,
        label: 'workspaceNav.repositories',
        group: NavigationGroup.Setup,
    },
    { path: WorkspacePath.Workers, label: 'workspaceNav.workers', group: NavigationGroup.Setup },
    { path: WorkspacePath.Usage, label: 'workspaceNav.usage', group: NavigationGroup.Setup },
    { path: WorkspacePath.Settings, label: 'workspaceNav.settings', group: NavigationGroup.Setup },
] as const satisfies ReadonlyArray<{
    path: WorkspacePath;
    label: `workspaceNav.${string}`;
    group: NavigationGroup;
}>;
