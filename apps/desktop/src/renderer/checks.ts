import type { SetupCheck } from '@landed/contracts';
import type { LandedShellBridge } from '../shared/shell-bridge';
import { applyTheme, h, statusIcon } from './dom';

// The setup checks: what the local workers need, what was found, why it matters and the one
// action that fixes it. After the welcome it is step 2 of 2; later it opens from Settings → Desktop.

declare global {
    interface Window {
        readonly landedShell: LandedShellBridge;
    }
}

const shell = window.landedShell;
const root = document.getElementById('root') as HTMLElement;
const firstRun = new URLSearchParams(location.search).get('step') === 'first';

const NAMES: Record<SetupCheck['id'], string> = {
    claude: 'Claude Code',
    git: 'git',
    gh: 'GitHub CLI',
    npx: 'uvx and npx',
    node: 'Node.js',
};

const WHY: Record<SetupCheck['id'], string> = {
    claude: 'Every agent step and chat runs as a Claude Code session on a worker. Workers take no jobs until it is installed and signed in.',
    git: 'Workers clone repositories, create branches and commit.',
    gh: 'Needed for Push & PR steps and for repositories that sign in with gh. Without it, pipelines stop before opening a pull request.',
    npx: 'Start MCP servers: npx for Node servers, uvx for Python servers.',
    node: 'Runs the worker and npx. Nothing to install.',
};

let checks: readonly SetupCheck[] | null = null;
let running = false;
let installing = false;
const installLines: string[] = [];

function badge(check: SetupCheck): HTMLElement {
    if (check.id === 'node') return h('span', { class: 'badge bundled' }, 'Bundled');
    return check.required
        ? h('span', { class: 'badge' }, 'Required')
        : h('span', { class: 'badge optional' }, 'Optional');
}

function actions(check: SetupCheck): HTMLElement[] {
    if (check.id === 'claude' && check.status === 'missing') {
        return [
            h(
                'button',
                {
                    class: 'btn primary',
                    type: 'button',
                    disabled: installing,
                    onclick: () => void install(),
                },
                installing ? 'Installing…' : 'Install Claude Code',
            ),
            h(
                'button',
                { class: 'btn', type: 'button', onclick: () => void chooseClaude() },
                'Choose file…',
            ),
        ];
    }
    if (check.id === 'claude' && check.status === 'warn') {
        return [
            h(
                'button',
                { class: 'btn primary', type: 'button', onclick: () => void signIn() },
                '›_  Sign in',
            ),
        ];
    }
    if (check.status !== 'ok' && check.id !== 'node') {
        const label =
            check.id === 'git' ? 'Install git' : check.id === 'gh' ? 'Install gh' : 'Install uv';
        return [
            h(
                'button',
                {
                    class: 'btn',
                    type: 'button',
                    onclick: () => void shell.checks.openDocs(check.id),
                },
                `↗  ${label}`,
            ),
        ];
    }
    return [];
}

function found(check: SetupCheck): HTMLElement {
    if (check.id === 'claude' && check.signedIn === false) {
        return h(
            'div',
            { class: 'found' },
            check.found,
            ' · ',
            h('span', { class: 'not-signed-in' }, 'not signed in'),
        );
    }
    const marker = ' · signed in';
    const at = check.found.indexOf(marker);
    if (check.id === 'claude' && at >= 0) {
        return h(
            'div',
            { class: 'found' },
            check.found.slice(0, at),
            ' · ',
            h('span', { class: 'signed-in' }, 'signed in'),
            check.found.slice(at + marker.length),
        );
    }
    return h('div', { class: 'found' }, check.found);
}

function row(check: SetupCheck): HTMLElement {
    const words =
        check.status === 'ok' ? 'Passed' : check.status === 'warn' ? 'Needs attention' : 'Missing';
    return h(
        'li',
        { class: 'check' },
        statusIcon(check.status, words),
        h('div', { class: 'title' }, NAMES[check.id], badge(check)),
        h('div', { class: 'actions' }, ...actions(check)),
        found(check),
        h('div', { class: 'why' }, WHY[check.id]),
        check.id === 'claude' && installLines.length > 0
            ? h(
                  'pre',
                  { class: 'log-box output', 'aria-label': 'Install output' },
                  installLines.slice(-40).join('\n'),
              )
            : null,
        check.id === 'claude' && check.status === 'missing'
            ? h(
                  'div',
                  { class: 'why' },
                  '“Install” runs npm install -g @anthropic-ai/claude-code with the bundled Node and shows the output.',
              )
            : null,
        check.id === 'claude' && check.status === 'warn'
            ? h(
                  'div',
                  { class: 'why' },
                  '“Sign in” opens a terminal with claude running. Check again when you finish.',
              )
            : null,
    );
}

function summary(list: readonly SetupCheck[]): string {
    const requiredOk = list
        .filter((check) => check.required)
        .every((check) => check.status === 'ok');
    const optionalMissing = list.filter((check) => !check.required && check.status !== 'ok').length;
    const first = requiredOk ? 'Required checks pass' : 'A required check fails';
    return optionalMissing > 0 ? `${first} · ${optionalMissing} optional missing` : first;
}

function render(): void {
    const header = h(
        'header',
        {},
        h(
            'div',
            {},
            firstRun ? h('div', { class: 'muted' }, 'Step 2 of 2') : null,
            h('h1', {}, firstRun ? 'Check your setup' : 'Setup checks'),
            h(
                'p',
                {},
                'The local worker runs Claude Code and git from this computer. Here is what Landed found.',
            ),
        ),
        h(
            'button',
            {
                class: 'btn ghost',
                type: 'button',
                disabled: running,
                onclick: () => void runChecks(),
            },
            running ? 'Checking…' : '↻  Check again',
        ),
    );
    const list =
        checks === null
            ? h(
                  'p',
                  { class: 'muted', role: 'status' },
                  'Checking Claude Code, git, gh, uvx and Node…',
              )
            : h(
                  'ul',
                  { class: 'check-list', style: undefined, 'aria-label': 'Setup checks' },
                  ...checks.map(row),
              );
    const footer = h(
        'footer',
        {},
        h(
            'button',
            { class: 'btn primary lg', type: 'button', onclick: () => void shell.checks.done() },
            firstRun ? 'Continue  →' : 'Done',
        ),
        firstRun
            ? h(
                  'button',
                  { class: 'btn ghost', type: 'button', onclick: () => void shell.checks.done() },
                  'Skip for now',
              )
            : null,
        checks === null ? null : h('span', { class: 'summary' }, summary(checks)),
    );
    root.replaceChildren(
        h(
            'div',
            { class: 'checks' },
            header,
            list,
            footer,
            h(
                'p',
                { class: 'later' },
                'Later: Settings → Desktop → Setup checks, or the worker’s page when a check fails.',
            ),
        ),
    );
}

async function runChecks(): Promise<void> {
    running = true;
    render();
    try {
        checks = await shell.checks.run();
    } finally {
        running = false;
        render();
    }
}

async function install(): Promise<void> {
    installing = true;
    render();
    const code = await shell.checks.installClaude();
    installing = false;
    if (code !== null)
        installLines.push(code === 0 ? '✓ Installed.' : `✗ npm stopped with exit code ${code}.`);
    await runChecks();
}

async function signIn(): Promise<void> {
    const opened = await shell.checks.signIn();
    if (!opened) {
        installLines.push('No terminal app was found. Open a terminal and run: claude /login');
        render();
    }
}

async function chooseClaude(): Promise<void> {
    if ((await shell.checks.chooseClaude()) !== null) await runChecks();
}

shell.checks.onInstallLine((line) => {
    installLines.push(line);
    render();
});

applyTheme();
render();
void runChecks();
