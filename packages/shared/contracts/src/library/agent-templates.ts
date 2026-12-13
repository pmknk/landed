import {
    DEFAULT_AGENT_MINUTES,
    DEFAULT_AGENT_SPEND_USD,
    DEFAULT_AGENT_TURNS,
    DEFAULT_CHECK_TRIES,
    AgentModel,
    AgentTemplate,
    FilesAccess,
    InternetAccess,
    type AgentSettings,
} from './agent.schema';

// The Landed agents a workspace can copy ("Copy a Landed agent"). A copy is the workspace's
// own from then on; it keeps its template's key only to show "From Landed".

/** What a copy starts with; it takes no skills or instructions, since a new workspace has none. */
export type AgentTemplateSettings = Omit<
    AgentSettings,
    'skills' | 'tools' | 'instructionRefs' | 'mcpServers'
>;

const COMMON: Pick<
    AgentTemplateSettings,
    | 'sites'
    | 'internet'
    | 'subAgents'
    | 'useRepositorySkills'
    | 'maxTurns'
    | 'maxSpendUsd'
    | 'maxMinutes'
    | 'milestones'
    | 'rules'
    | 'checks'
    | 'checkTries'
    | 'commandsMode'
> = {
    commandsMode: 'listed',
    sites: [],
    internet: InternetAccess.enum.off,
    subAgents: false,
    useRepositorySkills: true,
    maxTurns: DEFAULT_AGENT_TURNS,
    maxSpendUsd: DEFAULT_AGENT_SPEND_USD,
    maxMinutes: DEFAULT_AGENT_MINUTES,
    milestones: [],
    rules: [],
    checks: [],
    checkTries: DEFAULT_CHECK_TRIES,
};

export const AGENT_TEMPLATES: Readonly<Record<AgentTemplate, AgentTemplateSettings>> = {
    [AgentTemplate.enum['spec-writer']]: {
        ...COMMON,
        name: 'Spec writer',
        description: 'Turns a ticket into a spec with acceptance criteria and the files to change.',
        model: AgentModel.enum.opus,
        filesAccess: FilesAccess.enum.read,
        commands: ['git log *', 'git ls-files *'],
        instructions: [
            'You write the spec for one ticket before anyone changes code.',
            '',
            'Read the ticket, then read the code it touches. Do not guess how the code works: open the files.',
            '',
            'Write:',
            '- what changes for the user, in plain words;',
            '- acceptance criteria, each one testable;',
            '- the files to change and why;',
            '- open questions, if the ticket leaves any.',
            '',
            'Keep it short. Never change files.',
        ].join('\n'),
    },
    [AgentTemplate.enum.coder]: {
        ...COMMON,
        name: 'Coder',
        description: 'Changes code on the ticket branch and keeps tests passing.',
        model: AgentModel.enum.sonnet,
        filesAccess: FilesAccess.enum.edit,
        commands: [
            'git status',
            'git diff *',
            'git add *',
            'git commit *',
            'npm test',
            'npm run lint',
        ],
        maxTurns: 80,
        maxSpendUsd: 5,
        instructions: [
            'You implement the spec on the ticket branch.',
            '',
            'Follow the conventions of the repository: read nearby code before you write new code.',
            'Make the smallest change that meets every acceptance criterion.',
            'Run the tests and the linter before you finish, and fix what fails.',
            'Commit with a message that says what changed and why.',
            '',
            'If the spec is unclear, ask a person instead of guessing.',
        ].join('\n'),
    },
    [AgentTemplate.enum.reviewer]: {
        ...COMMON,
        name: 'Reviewer',
        description: 'Reviews a diff against the spec and picks an output.',
        model: AgentModel.enum.opus,
        filesAccess: FilesAccess.enum.read,
        commands: ['git diff *', 'git log *', 'npm test'],
        instructions: [
            'You are a senior reviewer.',
            '',
            'Read the diff and the spec before you judge. Compare behaviour, not style.',
            "Formatting is the linter's job.",
            '',
            'For every problem give the file, the line and why it matters.',
            'Prefer one clear comment over many small ones.',
            'Never change files.',
        ].join('\n'),
    },
    [AgentTemplate.enum['test-writer']]: {
        ...COMMON,
        name: 'Test writer',
        description: 'Adds missing unit and e2e tests for the change.',
        model: AgentModel.enum.sonnet,
        filesAccess: FilesAccess.enum.edit,
        commands: ['git diff *', 'git add *', 'git commit *', 'npm test', 'npx playwright test *'],
        maxTurns: 60,
        instructions: [
            'You add the tests the change is missing.',
            '',
            'Read the spec and the diff. For every acceptance criterion, check that a test covers it.',
            'Write tests the way the repository already writes them: same tools, same folders, same style.',
            'Test behaviour, not implementation details.',
            'Run the tests and make sure the new ones pass. Never change production code.',
        ].join('\n'),
    },
};
