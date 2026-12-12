// The workspace's own pages, the "Workspace" group of the workspace navigation, in the drawn
// order: each page's path and the `common` message that names it.

/** The paths of the workspace's pages. */
export const WorkspacePath = {
    Home: '/',
    // What waits on a person: questions and stuck tickets.
    Inbox: '/inbox',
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
    // The machines Landed reaches the code through.
    Workers: '/workers',
    // The Git repositories steps work in, and where each is on the workers.
    Repositories: '/repositories',
    // What Claude spent on the workers: tokens and API-equivalent cost of every run.
    Usage: '/usage',
    Settings: '/settings',
} as const;
export type WorkspacePath = (typeof WorkspacePath)[keyof typeof WorkspacePath];

export const WORKSPACE_PAGES = [
    { path: WorkspacePath.Home, label: 'workspaceNav.home' },
    { path: WorkspacePath.Inbox, label: 'workspaceNav.inbox' },
    { path: WorkspacePath.Projects, label: 'workspaceNav.projects' },
    { path: WorkspacePath.Agents, label: 'workspaceNav.agents' },
    { path: WorkspacePath.Skills, label: 'workspaceNav.skills' },
    { path: WorkspacePath.Instructions, label: 'workspaceNav.instructions' },
    { path: WorkspacePath.Blocks, label: 'workspaceNav.blocks' },
    { path: WorkspacePath.Memory, label: 'workspaceNav.memory' },
    { path: WorkspacePath.Flows, label: 'workspaceNav.flows' },
    { path: WorkspacePath.Workers, label: 'workspaceNav.workers' },
    { path: WorkspacePath.Repositories, label: 'workspaceNav.repositories' },
    { path: WorkspacePath.Usage, label: 'workspaceNav.usage' },
    { path: WorkspacePath.Settings, label: 'workspaceNav.settings' },
] as const satisfies ReadonlyArray<{ path: WorkspacePath; label: `workspaceNav.${string}` }>;
