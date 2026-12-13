import { z } from 'zod';
import { SecretName } from './block-base';
import type { HttpHeader, McpEnvVar, McpTransport } from './block.schema';
import { McpServerSettings, McpTemplateId } from './mcp-server.schema';

// Ready-made MCP servers ("New MCP server" → pick a template): data, not code paths. Each one
// says how a worker starts or reaches the server, the few fields a person fills (a site URL, an
// email, a project…), the secrets it reads on the worker (by name: `landed secret set NAME`),
// what the worker must have installed, where to get the token, and the tool filter an agent
// should start with. Every command, package, URL and variable name was checked against the
// project's own README or docs (`sources`); one that could not be is `verified: false`.
// `support: 'needsSignIn'` lists a hosted server that only works after a browser sign-in
// (OAuth), which Landed's workers cannot do yet: it is shown, greyed, so people know why.
//
// Values in `args`, `url`, `env` and `headers` may hold `{field}` placeholders; an entry whose
// value comes out empty is left out (so an optional field left blank adds nothing), and one with
// `when: 'field'` only when that field is filled. `{ secret: 'key' }` reads the template secret
// `key` — the worker secret the person names (its suggested name by default).

export const McpTemplateCategory = z.enum([
    'issueTracking',
    'codeHosting',
    'errorsMonitoring',
    'docsKnowledge',
    'chat',
    'databases',
    'browser',
    'design',
]);
export type McpTemplateCategory = z.infer<typeof McpTemplateCategory>;

/** The (lucide) icon a template shows: no logos, only generic pictures. */
export const McpTemplateIcon = z.enum([
    'ticket',
    'list-checks',
    'git-branch',
    'git-merge',
    'bug',
    'book-open',
    'notebook',
    'message-square',
    'database',
    'globe',
    'pen-tool',
    'layers',
]);
export type McpTemplateIcon = z.infer<typeof McpTemplateIcon>;

/** What a worker needs installed to start a template's command. */
export const McpPrerequisiteId = z.enum(['uvx', 'node', 'docker']);
export type McpPrerequisiteId = z.infer<typeof McpPrerequisiteId>;

export interface McpPrerequisite {
    readonly id: McpPrerequisiteId;
    readonly label: string;
    /** A command that shows whether it is there. */
    readonly check: string;
    readonly installUrl: string;
}

export const MCP_PREREQUISITES: Readonly<Record<McpPrerequisiteId, McpPrerequisite>> = {
    uvx: {
        id: 'uvx',
        label: 'uv (uvx)',
        check: 'uvx --version',
        installUrl: 'https://docs.astral.sh/uv/getting-started/installation/',
    },
    node: {
        id: 'node',
        label: 'Node.js 20+ (npx)',
        check: 'npx --version',
        installUrl: 'https://nodejs.org/en/download',
    },
    docker: {
        id: 'docker',
        label: 'Docker',
        check: 'docker --version',
        installUrl: 'https://docs.docker.com/get-started/get-docker/',
    },
};

/** A value a person types for a template (or a toggle they switch). */
export interface McpTemplateField {
    /** Its `{key}` placeholder. */
    readonly key: string;
    readonly label: string;
    readonly hint: string;
    readonly placeholder: string;
    readonly kind: 'text' | 'url' | 'email' | 'toggle';
    readonly required: boolean;
    /** What it starts with: text, or `on`/`off` for a toggle. */
    readonly initial: string;
    /** A toggle's value when on and when off ('' leaves the entry out). */
    readonly on?: string;
    readonly off?: string;
}

/** A worker secret a template reads. */
export interface McpTemplateSecret {
    readonly key: string;
    readonly label: string;
    /** The worker secret's name it suggests (`landed secret set <name>`). */
    readonly suggested: SecretName;
    /** What goes before the value, e.g. `Bearer `. */
    readonly prefix: string;
}

/** An env variable or a header of a template: text with placeholders, or a secret. */
export interface McpTemplateEntry {
    readonly name: string;
    readonly value: string | { readonly secret: string };
    /** Only when this field is filled. */
    readonly when?: string;
}

export interface McpTemplate {
    readonly id: McpTemplateId;
    readonly name: string;
    readonly category: McpTemplateCategory;
    readonly icon: McpTemplateIcon;
    /** One line: what agents can do with it. */
    readonly description: string;
    /** `ready`, or a hosted server that needs a browser sign-in (not supported yet). */
    readonly support: 'ready' | 'needsSignIn';
    /** The server name it suggests. */
    readonly serverName: string;
    readonly transport: McpTransport;
    readonly command: string;
    readonly args: readonly string[];
    readonly url: string;
    readonly env: readonly McpTemplateEntry[];
    readonly headers: readonly McpTemplateEntry[];
    readonly fields: readonly McpTemplateField[];
    readonly secrets: readonly McpTemplateSecret[];
    readonly prerequisites: readonly McpPrerequisiteId[];
    /** Where to get the token, and the steps; null when it needs none. */
    readonly token: { readonly url: string; readonly steps: readonly string[] } | null;
    /** The filter an agent starts with: only the tools that read, or all of them. */
    readonly defaultFilter: 'readOnly' | 'all';
    /** The project's docs. */
    readonly docsUrl: string;
    /** The pages its command, names and URL were checked against. */
    readonly sources: readonly string[];
    /** Whether every name was found in those pages. */
    readonly verified: boolean;
    /** Anything to know: limits, who maintains it, what it is not. */
    readonly note: string;
    /** A ready template to use instead (for one that needs a sign-in). */
    readonly alternative?: McpTemplateId;
}

const READ_ONLY_HINT =
    'Tools that change things are not offered at all. Turn off only for agents that must write.';

const readOnlyToggle = (on: string, off = ''): McpTemplateField => ({
    key: 'readOnly',
    label: 'Read-only mode',
    hint: READ_ONLY_HINT,
    placeholder: '',
    kind: 'toggle',
    required: false,
    initial: 'on',
    on,
    off,
});

const ATLASSIAN_TOKEN = {
    url: 'https://id.atlassian.com/manage-profile/security/api-tokens',
    steps: [
        'Sign in to Atlassian as the account the agents should act as (a bot account is best).',
        'Open Security → API tokens and choose "Create API token".',
        'Name it "Landed", copy the token and set it on the worker (below).',
    ],
};

const MCP_ATLASSIAN_SOURCES = [
    'https://github.com/sooperset/mcp-atlassian',
    'https://raw.githubusercontent.com/sooperset/mcp-atlassian/main/README.md',
    'https://raw.githubusercontent.com/sooperset/mcp-atlassian/main/.env.example',
];

const notReady = (
    template: Pick<
        McpTemplate,
        | 'id'
        | 'name'
        | 'category'
        | 'icon'
        | 'description'
        | 'url'
        | 'docsUrl'
        | 'sources'
        | 'verified'
        | 'note'
    > & { alternative?: McpTemplateId },
): McpTemplate => ({
    ...template,
    support: 'needsSignIn',
    serverName: template.id,
    transport: 'http',
    command: '',
    args: [],
    env: [],
    headers: [],
    fields: [],
    secrets: [],
    prerequisites: [],
    token: null,
    defaultFilter: 'readOnly',
});

/** Every ready-made MCP server, in the order the gallery shows them. */
export const MCP_TEMPLATES: readonly McpTemplate[] = [
    {
        id: 'jira',
        name: 'Jira',
        category: 'issueTracking',
        icon: 'ticket',
        description:
            'Search, read and (if allowed) create or update Jira issues; Confluence pages too when you add its URL.',
        support: 'ready',
        serverName: 'jira',
        transport: 'stdio',
        command: 'uvx',
        args: ['mcp-atlassian'],
        url: '',
        env: [
            { name: 'JIRA_URL', value: '{jiraUrl}' },
            { name: 'JIRA_USERNAME', value: '{email}' },
            { name: 'JIRA_API_TOKEN', value: { secret: 'token' } },
            { name: 'JIRA_PROJECTS_FILTER', value: '{projects}' },
            { name: 'CONFLUENCE_URL', value: '{confluenceUrl}' },
            { name: 'CONFLUENCE_USERNAME', value: '{email}', when: 'confluenceUrl' },
            { name: 'CONFLUENCE_API_TOKEN', value: { secret: 'token' }, when: 'confluenceUrl' },
            { name: 'READ_ONLY_MODE', value: '{readOnly}' },
        ],
        headers: [],
        fields: [
            {
                key: 'jiraUrl',
                label: 'Jira site URL',
                hint: 'Your Jira Cloud site.',
                placeholder: 'https://your-company.atlassian.net',
                kind: 'url',
                required: true,
                initial: '',
            },
            {
                key: 'email',
                label: 'Atlassian account email',
                hint: 'The account the API token belongs to.',
                placeholder: 'bot@your-company.com',
                kind: 'email',
                required: true,
                initial: '',
            },
            {
                key: 'projects',
                label: 'Projects (optional)',
                hint: 'Only these project keys, comma-separated. Blank: every project the account sees.',
                placeholder: 'WEB,OPS',
                kind: 'text',
                required: false,
                initial: '',
            },
            {
                key: 'confluenceUrl',
                label: 'Confluence URL (optional)',
                hint: 'Adds the Confluence tools with the same email and token.',
                placeholder: 'https://your-company.atlassian.net/wiki',
                kind: 'url',
                required: false,
                initial: '',
            },
            readOnlyToggle('true'),
        ],
        secrets: [
            { key: 'token', label: 'Atlassian API token', suggested: 'JIRA_API_TOKEN', prefix: '' },
        ],
        prerequisites: ['uvx'],
        token: ATLASSIAN_TOKEN,
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/sooperset/mcp-atlassian',
        sources: MCP_ATLASSIAN_SOURCES,
        verified: true,
        note: 'Community server (sooperset/mcp-atlassian), not Atlassian’s own. For Jira Server or Data Center, use JIRA_PERSONAL_TOKEN instead of the email and API token on the server’s page.',
    },
    {
        id: 'confluence',
        name: 'Confluence',
        category: 'docsKnowledge',
        icon: 'book-open',
        description:
            'Search and read Confluence pages and spaces; create or edit pages if allowed.',
        support: 'ready',
        serverName: 'confluence',
        transport: 'stdio',
        command: 'uvx',
        args: ['mcp-atlassian'],
        url: '',
        env: [
            { name: 'CONFLUENCE_URL', value: '{confluenceUrl}' },
            { name: 'CONFLUENCE_USERNAME', value: '{email}' },
            { name: 'CONFLUENCE_API_TOKEN', value: { secret: 'token' } },
            { name: 'CONFLUENCE_SPACES_FILTER', value: '{spaces}' },
            { name: 'READ_ONLY_MODE', value: '{readOnly}' },
        ],
        headers: [],
        fields: [
            {
                key: 'confluenceUrl',
                label: 'Confluence URL',
                hint: 'Your Confluence Cloud site, ending in /wiki.',
                placeholder: 'https://your-company.atlassian.net/wiki',
                kind: 'url',
                required: true,
                initial: '',
            },
            {
                key: 'email',
                label: 'Atlassian account email',
                hint: 'The account the API token belongs to.',
                placeholder: 'bot@your-company.com',
                kind: 'email',
                required: true,
                initial: '',
            },
            {
                key: 'spaces',
                label: 'Spaces (optional)',
                hint: 'Only these space keys, comma-separated.',
                placeholder: 'ENG,DOCS',
                kind: 'text',
                required: false,
                initial: '',
            },
            readOnlyToggle('true'),
        ],
        secrets: [
            {
                key: 'token',
                label: 'Atlassian API token',
                suggested: 'CONFLUENCE_API_TOKEN',
                prefix: '',
            },
        ],
        prerequisites: ['uvx'],
        token: ATLASSIAN_TOKEN,
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/sooperset/mcp-atlassian',
        sources: MCP_ATLASSIAN_SOURCES,
        verified: true,
        note: 'Same community server as the Jira template (sooperset/mcp-atlassian). Use the Jira template with a Confluence URL for both in one server.',
    },
    {
        id: 'linear',
        name: 'Linear',
        category: 'issueTracking',
        icon: 'list-checks',
        description: 'Find, read, create and update Linear issues, projects and comments.',
        support: 'ready',
        serverName: 'linear',
        transport: 'http',
        command: '',
        args: [],
        url: 'https://mcp.linear.app/mcp',
        env: [],
        headers: [{ name: 'Authorization', value: { secret: 'apiKey' } }],
        fields: [],
        secrets: [
            {
                key: 'apiKey',
                label: 'Linear API key',
                suggested: 'LINEAR_API_KEY',
                prefix: 'Bearer ',
            },
        ],
        prerequisites: [],
        token: {
            url: 'https://linear.app/settings/account/security',
            steps: [
                'In Linear, open Settings → Account → Security & access.',
                'Under "Personal API keys", create a key named "Landed" (read-only access is enough for read-only agents).',
                'Copy the key and set it on the worker (below).',
            ],
        },
        defaultFilter: 'readOnly',
        docsUrl: 'https://linear.app/docs/mcp',
        sources: ['https://linear.app/docs/mcp'],
        verified: true,
        note: 'Linear’s own hosted server. Its docs say an API key works in an "Authorization: Bearer" header instead of the browser sign-in.',
    },
    {
        id: 'github',
        name: 'GitHub',
        category: 'codeHosting',
        icon: 'git-branch',
        description: 'Repositories, issues, pull requests, Actions and code search on github.com.',
        support: 'ready',
        serverName: 'github',
        transport: 'http',
        command: '',
        args: [],
        url: 'https://api.githubcopilot.com/mcp/',
        env: [],
        headers: [
            { name: 'Authorization', value: { secret: 'token' } },
            { name: 'X-MCP-Toolsets', value: '{toolsets}' },
            { name: 'X-MCP-Readonly', value: '{readOnly}' },
        ],
        fields: [
            {
                key: 'toolsets',
                label: 'Toolsets (optional)',
                hint: 'Only these toolsets, comma-separated. Blank: the default set.',
                placeholder: 'repos,issues,pull_requests',
                kind: 'text',
                required: false,
                initial: '',
            },
            readOnlyToggle('true'),
        ],
        secrets: [
            {
                key: 'token',
                label: 'GitHub personal access token',
                suggested: 'GITHUB_MCP_TOKEN',
                prefix: 'Bearer ',
            },
        ],
        prerequisites: [],
        token: {
            url: 'https://github.com/settings/personal-access-tokens/new',
            steps: [
                'Create a fine-grained personal access token named "Landed".',
                'Pick the repositories agents may see; give read access (Contents, Issues, Pull requests) — write only if they must write.',
                'Copy the token and set it on the worker (below).',
            ],
        },
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/github/github-mcp-server',
        sources: [
            'https://raw.githubusercontent.com/github/github-mcp-server/main/README.md',
            'https://raw.githubusercontent.com/github/github-mcp-server/main/docs/remote-server.md',
        ],
        verified: true,
        note: 'GitHub’s own hosted server with a personal access token. For GitHub Enterprise Server, use the "GitHub (Docker)" template.',
    },
    {
        id: 'github-docker',
        name: 'GitHub (Docker)',
        category: 'codeHosting',
        icon: 'git-branch',
        description:
            'GitHub’s server run locally in Docker on the worker; also for GitHub Enterprise.',
        support: 'ready',
        serverName: 'github',
        transport: 'stdio',
        command: 'docker',
        args: [
            'run',
            '-i',
            '--rm',
            '-e',
            'GITHUB_PERSONAL_ACCESS_TOKEN',
            '-e',
            'GITHUB_READ_ONLY',
            '-e',
            'GITHUB_TOOLSETS',
            '-e',
            'GITHUB_HOST',
            'ghcr.io/github/github-mcp-server',
        ],
        url: '',
        env: [
            { name: 'GITHUB_PERSONAL_ACCESS_TOKEN', value: { secret: 'token' } },
            { name: 'GITHUB_READ_ONLY', value: '{readOnly}' },
            { name: 'GITHUB_TOOLSETS', value: '{toolsets}' },
            { name: 'GITHUB_HOST', value: '{host}' },
        ],
        headers: [],
        fields: [
            {
                key: 'host',
                label: 'GitHub Enterprise host (optional)',
                hint: 'Blank for github.com.',
                placeholder: 'https://github.your-company.com',
                kind: 'url',
                required: false,
                initial: '',
            },
            {
                key: 'toolsets',
                label: 'Toolsets (optional)',
                hint: 'Only these toolsets, comma-separated.',
                placeholder: 'repos,issues,pull_requests',
                kind: 'text',
                required: false,
                initial: '',
            },
            readOnlyToggle('1'),
        ],
        secrets: [
            {
                key: 'token',
                label: 'GitHub personal access token',
                suggested: 'GITHUB_PERSONAL_ACCESS_TOKEN',
                prefix: '',
            },
        ],
        prerequisites: ['docker'],
        token: {
            url: 'https://github.com/settings/personal-access-tokens/new',
            steps: [
                'Create a fine-grained personal access token named "Landed" (on your Enterprise host for GHES).',
                'Pick the repositories agents may see and give read access.',
                'Copy the token and set it on the worker (below).',
            ],
        },
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/github/github-mcp-server',
        sources: ['https://raw.githubusercontent.com/github/github-mcp-server/main/README.md'],
        verified: true,
        note: 'The worker pulls ghcr.io/github/github-mcp-server the first time.',
    },
    {
        id: 'gitlab',
        name: 'GitLab',
        category: 'codeHosting',
        icon: 'git-merge',
        description: 'Projects, issues, merge requests, pipelines and wikis on GitLab.',
        support: 'ready',
        serverName: 'gitlab',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@zereight/mcp-gitlab'],
        url: '',
        env: [
            { name: 'GITLAB_PERSONAL_ACCESS_TOKEN', value: { secret: 'token' } },
            { name: 'GITLAB_API_URL', value: '{apiUrl}' },
            { name: 'GITLAB_PERMISSION_MODE', value: '{readOnly}' },
        ],
        headers: [],
        fields: [
            {
                key: 'apiUrl',
                label: 'GitLab API URL',
                hint: 'Your instance’s API, ending in /api/v4.',
                placeholder: 'https://gitlab.com/api/v4',
                kind: 'url',
                required: true,
                initial: 'https://gitlab.com/api/v4',
            },
            readOnlyToggle('readonly'),
        ],
        secrets: [
            {
                key: 'token',
                label: 'GitLab personal access token',
                suggested: 'GITLAB_PERSONAL_ACCESS_TOKEN',
                prefix: '',
            },
        ],
        prerequisites: ['node'],
        token: {
            url: 'https://gitlab.com/-/user_settings/personal_access_tokens',
            steps: [
                'In GitLab, open Preferences → Access tokens → Add new token (on your own instance for self-managed).',
                'Give it the read_api scope (api only if agents must write).',
                'Copy the token and set it on the worker (below).',
            ],
        },
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/zereight/gitlab-mcp',
        sources: ['https://cdn.jsdelivr.net/npm/@zereight/mcp-gitlab/README.md'],
        verified: true,
        note: 'Community server (zereight/gitlab-mcp). GitLab’s own server (/api/v4/mcp) needs a browser sign-in or a fine-grained token Landed cannot send yet.',
    },
    {
        id: 'sentry',
        name: 'Sentry',
        category: 'errorsMonitoring',
        icon: 'bug',
        description: 'Look up Sentry issues, events, stack traces and releases.',
        support: 'ready',
        serverName: 'sentry',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@sentry/mcp-server@latest'],
        url: '',
        env: [
            { name: 'SENTRY_AUTH_TOKEN', value: { secret: 'token' } },
            { name: 'SENTRY_HOST', value: '{host}' },
        ],
        headers: [],
        fields: [
            {
                key: 'host',
                label: 'Self-hosted Sentry host (optional)',
                hint: 'Blank for sentry.io.',
                placeholder: 'sentry.your-company.com',
                kind: 'text',
                required: false,
                initial: '',
            },
        ],
        secrets: [
            {
                key: 'token',
                label: 'Sentry user auth token',
                suggested: 'SENTRY_AUTH_TOKEN',
                prefix: '',
            },
        ],
        prerequisites: ['node'],
        token: {
            url: 'https://sentry.io/settings/account/api/auth-tokens/',
            steps: [
                'In Sentry, open User settings → Personal tokens → Create New Token.',
                'Give it org:read, project:read, team:read and event:read (the server’s docs list write scopes for its write tools).',
                'Copy the token and set it on the worker (below).',
            ],
        },
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/getsentry/sentry-mcp',
        sources: ['https://raw.githubusercontent.com/getsentry/sentry-mcp/main/README.md'],
        verified: true,
        note: 'Sentry’s own server, run with npx (its README now also offers the Sentry CLI). SENTRY_ACCESS_TOKEN is the older name of SENTRY_AUTH_TOKEN.',
    },
    {
        id: 'notion',
        name: 'Notion',
        category: 'docsKnowledge',
        icon: 'notebook',
        description: 'Search, read and edit the Notion pages and databases shared with it.',
        support: 'ready',
        serverName: 'notion',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@notionhq/notion-mcp-server'],
        url: '',
        env: [{ name: 'NOTION_TOKEN', value: { secret: 'token' } }],
        headers: [],
        fields: [],
        secrets: [
            {
                key: 'token',
                label: 'Notion integration secret',
                suggested: 'NOTION_TOKEN',
                prefix: '',
            },
        ],
        prerequisites: ['node'],
        token: {
            url: 'https://www.notion.so/profile/integrations',
            steps: [
                'Create an internal integration named "Landed" (give it "Read content" only for read-only agents).',
                'Copy its "Internal Integration Secret" and set it on the worker (below).',
                'In Notion, share each page or database agents may see with the integration (••• → Connections).',
            ],
        },
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/makenotion/notion-mcp-server',
        sources: ['https://raw.githubusercontent.com/makenotion/notion-mcp-server/main/README.md'],
        verified: true,
        note: 'Notion’s own local server with an integration secret. Notion’s hosted server needs a browser sign-in.',
    },
    {
        id: 'slack',
        name: 'Slack',
        category: 'chat',
        icon: 'message-square',
        description:
            'Read Slack channels, threads and users. Posting stays off unless you turn it on.',
        support: 'ready',
        serverName: 'slack',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'slack-mcp-server@latest', '--transport', 'stdio'],
        url: '',
        env: [{ name: 'SLACK_MCP_XOXB_TOKEN', value: { secret: 'token' } }],
        headers: [],
        fields: [],
        secrets: [
            {
                key: 'token',
                label: 'Slack bot token (xoxb-…)',
                suggested: 'SLACK_BOT_TOKEN',
                prefix: '',
            },
        ],
        prerequisites: ['node'],
        token: {
            url: 'https://api.slack.com/apps',
            steps: [
                'Create a Slack app for your workspace ("From scratch").',
                'Under OAuth & Permissions add bot scopes such as channels:history, channels:read, users:read; install it to the workspace.',
                'Copy the "Bot User OAuth Token" (xoxb-…), set it on the worker (below) and invite the bot to the channels agents may read.',
            ],
        },
        defaultFilter: 'readOnly',
        docsUrl: 'https://github.com/korotovsky/slack-mcp-server',
        sources: [
            'https://github.com/korotovsky/slack-mcp-server',
            'https://unpkg.com/slack-mcp-server/README.md',
        ],
        verified: true,
        note: 'Community server (korotovsky/slack-mcp-server). Posting messages is off by default (SLACK_MCP_ADD_MESSAGE_TOOL turns it on); message search does not work with a bot token. Slack’s own hosted server needs a registered app and sign-in.',
    },
    {
        id: 'postgres',
        name: 'Postgres',
        category: 'databases',
        icon: 'database',
        description:
            'Look at a Postgres database’s schema, run queries and explain plans — read-only by default.',
        support: 'ready',
        serverName: 'postgres',
        transport: 'stdio',
        command: 'uvx',
        args: ['postgres-mcp', '--access-mode={readOnly}'],
        url: '',
        env: [{ name: 'DATABASE_URI', value: { secret: 'uri' } }],
        headers: [],
        fields: [
            {
                ...readOnlyToggle('restricted', 'unrestricted'),
                hint: 'Restricted: read-only transactions with a time limit. Also connect as a database user that can only SELECT.',
            },
        ],
        secrets: [
            {
                key: 'uri',
                label: 'Connection string (postgresql://user:password@host:5432/db)',
                suggested: 'POSTGRES_DATABASE_URI',
                prefix: '',
            },
        ],
        prerequisites: ['uvx'],
        token: null,
        defaultFilter: 'all',
        docsUrl: 'https://github.com/crystaldba/postgres-mcp',
        sources: ['https://raw.githubusercontent.com/crystaldba/postgres-mcp/main/README.md'],
        verified: true,
        note: 'Postgres MCP Pro (crystaldba/postgres-mcp). The whole connection string is a secret, since it holds the password.',
    },
    {
        id: 'playwright',
        name: 'Playwright browser',
        category: 'browser',
        icon: 'globe',
        description:
            'A real browser agents can drive: open pages, click, fill forms, take snapshots.',
        support: 'ready',
        serverName: 'playwright',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@playwright/mcp@latest', '{headless}'],
        url: '',
        env: [],
        headers: [],
        fields: [
            {
                key: 'headless',
                label: 'Headless',
                hint: 'No browser window on the worker’s screen. Turn off to watch it work.',
                placeholder: '',
                kind: 'toggle',
                required: false,
                initial: 'on',
                on: '--headless',
                off: '',
            },
        ],
        secrets: [],
        prerequisites: ['node'],
        token: null,
        defaultFilter: 'all',
        docsUrl: 'https://github.com/microsoft/playwright-mcp',
        sources: ['https://raw.githubusercontent.com/microsoft/playwright-mcp/main/README.md'],
        verified: true,
        note: 'Runs a browser on the worker, which can reach anything the worker can (including internal sites). No secret needed.',
    },
    {
        id: 'figma',
        name: 'Figma',
        category: 'design',
        icon: 'pen-tool',
        description:
            'Read Figma files and frames (layout, styles, components) to build from designs.',
        support: 'ready',
        serverName: 'figma',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'figma-developer-mcp', '--stdio'],
        url: '',
        env: [{ name: 'FIGMA_API_KEY', value: { secret: 'token' } }],
        headers: [],
        fields: [],
        secrets: [
            {
                key: 'token',
                label: 'Figma personal access token',
                suggested: 'FIGMA_API_KEY',
                prefix: '',
            },
        ],
        prerequisites: ['node'],
        token: {
            url: 'https://help.figma.com/hc/en-us/articles/8085703771159-Manage-personal-access-tokens',
            steps: [
                'In Figma, open Settings → Security → Personal access tokens → Generate new token.',
                'Give it read access to file content; copy it and set it on the worker (below).',
            ],
        },
        defaultFilter: 'all',
        docsUrl: 'https://github.com/GLips/Figma-Context-MCP',
        sources: ['https://raw.githubusercontent.com/GLips/Figma-Context-MCP/main/README.md'],
        verified: true,
        note: 'Community server (GLips/Figma-Context-MCP, "Framelink"); it only reads. Figma’s own hosted server needs a browser sign-in.',
    },
    notReady({
        id: 'slack-hosted',
        name: 'Slack (hosted by Slack)',
        category: 'chat',
        icon: 'message-square',
        description: 'Slack’s own hosted MCP server.',
        url: 'https://mcp.slack.com/mcp',
        docsUrl: 'https://docs.slack.dev/ai/mcp-server/',
        sources: ['https://docs.slack.dev/ai/mcp-server/'],
        verified: true,
        note: 'Needs a registered Slack app and each person’s OAuth sign-in in a browser.',
        alternative: 'slack',
    }),
    notReady({
        id: 'notion-hosted',
        name: 'Notion (hosted by Notion)',
        category: 'docsKnowledge',
        icon: 'notebook',
        description: 'Notion’s own hosted MCP server.',
        url: '',
        docsUrl: 'https://developers.notion.com/docs/mcp',
        sources: ['https://raw.githubusercontent.com/makenotion/notion-mcp-server/main/README.md'],
        verified: true,
        note: 'Signs in with OAuth in a browser; it takes no API token.',
        alternative: 'notion',
    }),
    notReady({
        id: 'atlassian-rovo',
        name: 'Atlassian Rovo (hosted)',
        category: 'issueTracking',
        icon: 'layers',
        description: 'Atlassian’s own hosted server for Jira and Confluence.',
        url: 'https://mcp.atlassian.com/v1/mcp',
        docsUrl:
            'https://support.atlassian.com/atlassian-rovo-mcp-server/docs/authentication-and-authorization/',
        sources: [
            'https://support.atlassian.com/atlassian-rovo-mcp-server/docs/authentication-and-authorization/',
            'https://support.atlassian.com/atlassian-rovo-mcp-server/docs/configuring-authentication-via-api-token',
        ],
        verified: false,
        note: 'Signs in with OAuth in a browser; API tokens work only when an organization admin turns them on. Not checked end to end.',
        alternative: 'jira',
    }),
    notReady({
        id: 'figma-hosted',
        name: 'Figma (hosted by Figma)',
        category: 'design',
        icon: 'pen-tool',
        description: 'Figma’s own hosted MCP server.',
        url: 'https://mcp.figma.com/mcp',
        docsUrl: 'https://developers.figma.com/docs/figma-mcp-server/',
        sources: ['https://developers.figma.com/docs/figma-mcp-server/'],
        verified: false,
        note: 'Connects through a browser sign-in to Figma; its docs do not offer a token for other clients.',
        alternative: 'figma',
    }),
];

/** The template with this id, or undefined. */
export const mcpTemplateOf = (id: string | null | undefined): McpTemplate | undefined =>
    id === null || id === undefined ? undefined : MCP_TEMPLATES.find((one) => one.id === id);

/**
 * What a person (or Ask AI) gives to make a server from a template: field values (a toggle
 * `on`/`off`), the worker secret names it reads (by template secret key; the suggested name
 * when left out), and an optional name and description.
 */
export const McpTemplateUse = z.object({
    templateId: McpTemplateId,
    name: z.string().trim().max(40).optional(),
    description: z.string().trim().max(2_000).optional(),
    values: z.record(z.string(), z.string().max(2_000)).default({}),
    secretNames: z.record(z.string(), SecretName).default({}),
});
export type McpTemplateUse = z.infer<typeof McpTemplateUse>;

/** Why a template could not make a server. */
export type McpTemplateProblem =
    | { readonly kind: 'unknownTemplate' }
    | { readonly kind: 'needsSignIn' }
    | { readonly kind: 'missingField'; readonly field: string }
    | { readonly kind: 'invalid'; readonly message: string };

/** A field's value as it goes into the server: typed text, or a toggle's on/off value. */
function fieldValue(field: McpTemplateField, values: Readonly<Record<string, string>>): string {
    const raw = values[field.key] ?? field.initial;
    if (field.kind === 'toggle') return (raw === 'off' ? field.off : field.on) ?? '';
    return raw.trim();
}

/** The worker secret name a template secret reads. */
export const mcpTemplateSecretName = (
    secret: McpTemplateSecret,
    secretNames: Readonly<Record<string, string>>,
): string => secretNames[secret.key]?.trim() || secret.suggested;

/**
 * The server settings a template makes with these values: placeholders filled, entries whose
 * value comes out empty (or whose `when` field is blank) left out, secrets by name.
 */
export function mcpServerFromTemplate(
    use: McpTemplateUse,
): { settings: McpServerSettings } | { problem: McpTemplateProblem } {
    const template = mcpTemplateOf(use.templateId);
    if (template === undefined) return { problem: { kind: 'unknownTemplate' } };
    if (template.support !== 'ready') return { problem: { kind: 'needsSignIn' } };
    const values = new Map(
        template.fields.map((field) => [field.key, fieldValue(field, use.values)]),
    );
    const missing = template.fields.find(
        (field) => field.required && field.kind !== 'toggle' && values.get(field.key) === '',
    );
    if (missing !== undefined) return { problem: { kind: 'missingField', field: missing.key } };
    const fill = (text: string): string =>
        text.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (_, key: string) => values.get(key) ?? '');
    const secrets = new Map(template.secrets.map((secret) => [secret.key, secret]));
    const entries = (list: readonly McpTemplateEntry[]): McpEnvVar[] =>
        list.flatMap((entry): McpEnvVar[] => {
            if (entry.when !== undefined && (values.get(entry.when) ?? '') === '') return [];
            if (typeof entry.value !== 'string') {
                const secret = secrets.get(entry.value.secret);
                if (secret === undefined) return [];
                return [
                    {
                        name: entry.name,
                        value: {
                            secret: mcpTemplateSecretName(secret, use.secretNames),
                            prefix: secret.prefix,
                        },
                    },
                ];
            }
            const value = fill(entry.value);
            return value === '' ? [] : [{ name: entry.name, value }];
        });
    const parsed = McpServerSettings.safeParse({
        name: use.name?.trim() || template.serverName,
        description: use.description?.trim() || template.description,
        transport: template.transport,
        command: template.command,
        args: template.args.map(fill).filter((arg) => arg !== ''),
        url: fill(template.url),
        env: entries(template.env),
        headers: entries(template.headers) satisfies HttpHeader[],
        readOnlyTools: [],
        templateId: template.id,
    });
    if (!parsed.success) {
        return { problem: { kind: 'invalid', message: parsed.error.issues[0]?.message ?? '' } };
    }
    return { settings: parsed.data };
}

/** Each template as Ask AI reads it (`list_mcp_templates`): what to fill, nothing else. */
export function mcpTemplateSummaries() {
    return MCP_TEMPLATES.map((template) => ({
        id: template.id,
        name: template.name,
        category: template.category,
        description: template.description,
        supported: template.support === 'ready',
        ...(template.support === 'ready'
            ? {
                  serverName: template.serverName,
                  runs:
                      template.transport === 'stdio'
                          ? [template.command, ...template.args].join(' ')
                          : template.url,
                  fields: template.fields.map((field) => ({
                      key: field.key,
                      label: field.label,
                      required: field.required,
                      ...(field.kind === 'toggle'
                          ? { toggle: true, initial: field.initial }
                          : { placeholder: field.placeholder }),
                  })),
                  secrets: template.secrets.map((secret) => ({
                      key: secret.key,
                      label: secret.label,
                      suggestedName: secret.suggested,
                  })),
                  workerNeeds: template.prerequisites.map((id) => MCP_PREREQUISITES[id].label),
                  defaultFilter: template.defaultFilter,
              }
            : { why: template.note, useInstead: template.alternative ?? null }),
        verified: template.verified,
        docsUrl: template.docsUrl,
    }));
}
