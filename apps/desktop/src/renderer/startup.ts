import type {
    LandedShellBridge,
    ShellState,
    StartupStep,
    StartupStepId,
    StopStep,
} from '../shared/shell-bridge';
import { applyTheme, h, logo, seconds, statusIcon } from './dom';

// The startup window: each step ticks off; a failing step says why and offers the fix; the
// first time, the welcome form once the services are up.

declare global {
    interface Window {
        readonly landedShell: LandedShellBridge;
    }
}

const shell = window.landedShell;
const root = document.getElementById('root') as HTMLElement;

const LABELS: Record<StartupStepId, string> = {
    database: 'Starting database',
    migrations: 'Running migrations',
    api: 'Starting API',
    workers: 'Starting workers',
    open: 'Opening Landed',
};

const STATUS_WORDS: Record<StartupStep['status'], string> = {
    pending: 'Not started',
    running: 'In progress',
    done: 'Done',
    failed: 'Failed',
};

function stepList(state: ShellState): HTMLElement {
    return h(
        'ol',
        { class: 'steps', 'aria-label': 'Starting Landed' },
        ...state.steps.map((step) =>
            h(
                'li',
                { class: `step ${step.status}` },
                statusIcon(step.status, STATUS_WORDS[step.status]),
                h(
                    'span',
                    { class: 'label' },
                    step.status === 'running' ? `${LABELS[step.id]}…` : LABELS[step.id],
                ),
                h(
                    'span',
                    { class: 'detail' },
                    [step.detail, seconds(step.ms)].filter((part) => part !== '').join(' · '),
                ),
            ),
        ),
    );
}

const STOP_LABELS: Record<StopStep['id'], string> = {
    workers: 'Stopping workers',
    api: 'Stopping API',
    database: 'Stopping database',
};

/** While Landed quits: "Shutting down…" and each step, so it does not look hung. */
function stoppingView(state: ShellState): HTMLElement {
    return h(
        'div',
        { class: 'startup' },
        logo(),
        h('h2', { role: 'status' }, 'Shutting down…'),
        h(
            'ol',
            { class: 'steps', 'aria-label': 'Shutting down Landed' },
            ...state.stopSteps.map((step) =>
                h(
                    'li',
                    { class: `step ${step.status}` },
                    statusIcon(step.status, STATUS_WORDS[step.status]),
                    h(
                        'span',
                        { class: 'label' },
                        step.status === 'running'
                            ? `${STOP_LABELS[step.id]}…`
                            : STOP_LABELS[step.id],
                    ),
                    h(
                        'span',
                        { class: 'detail' },
                        [step.detail, seconds(step.ms)].filter((part) => part !== '').join(' · '),
                    ),
                ),
            ),
        ),
    );
}

function startupView(state: ShellState): HTMLElement {
    if (state.phase === 'stopping') return stoppingView(state);
    const children: HTMLElement[] = [logo(), stepList(state)];
    const error = state.error;
    if (state.phase === 'error' && error !== null) {
        children.push(
            h(
                'section',
                { class: 'error-card', role: 'alert' },
                statusIcon('failed', 'Error'),
                h('h2', {}, error.title),
                h('p', { style: undefined }, error.message),
                h(
                    'div',
                    { class: 'actions' },
                    error.canStopLeftover
                        ? h(
                              'button',
                              {
                                  class: 'btn primary',
                                  type: 'button',
                                  onclick: () => void shell.stopLeftoverAndRetry(),
                              },
                              'Stop it and retry',
                          )
                        : error.nextPort !== null
                          ? h(
                                'button',
                                {
                                    class: 'btn primary',
                                    type: 'button',
                                    onclick: () =>
                                        void shell.useDatabasePort(error.nextPort as number),
                                },
                                `Use port ${error.nextPort} instead`,
                            )
                          : h(
                                'button',
                                {
                                    class: 'btn primary',
                                    type: 'button',
                                    onclick: () => void shell.retry(),
                                },
                                'Try again',
                            ),
                    h(
                        'button',
                        {
                            class: 'btn',
                            type: 'button',
                            onclick: () => void shell.showLog(error.step),
                        },
                        'Show log',
                    ),
                    error.canStopLeftover || error.nextPort !== null
                        ? h(
                              'button',
                              { class: 'btn', type: 'button', onclick: () => void shell.retry() },
                              'Try again',
                          )
                        : null,
                    h(
                        'button',
                        { class: 'btn ghost', type: 'button', onclick: () => void shell.quit() },
                        'Quit',
                    ),
                ),
                error.nextPort !== null
                    ? h(
                          'p',
                          { class: 'note' },
                          'Landed remembers the new port. You can change it later in Settings → Desktop → Ports.',
                      )
                    : null,
            ),
        );
        if (error.logTail.length > 0)
            children.push(
                h('pre', { class: 'log-box', 'aria-label': 'Log' }, error.logTail.join('\n')),
            );
    } else {
        children.push(
            h(
                'p',
                { class: 'footer' },
                `Landed ${state.version} · `,
                h(
                    'button',
                    { class: 'link', type: 'button', onclick: () => void shell.showLog('api') },
                    'Show log',
                ),
            ),
        );
    }
    return h('div', { class: 'startup' }, ...children);
}

/** What the person typed, kept across re-renders. */
const typed = { workspaceName: '', yourName: '', dataDir: '' };
let welcomeShown = false;

function welcomeView(state: ShellState): HTMLElement {
    const defaults = state.welcome;
    if (defaults === null) return startupView(state);
    if (!welcomeShown) {
        typed.workspaceName = defaults.workspaceName;
        typed.yourName = defaults.yourName;
        typed.dataDir = defaults.dataDir;
        welcomeShown = true;
    }
    const creating = state.phase === 'creating';
    const input = (
        id: string,
        key: keyof typeof typed,
        extra: Record<string, string | boolean> = {},
    ) =>
        h('input', {
            id,
            value: typed[key],
            autocomplete: 'off',
            spellcheck: 'false',
            disabled: creating,
            oninput: (event: Event) => {
                typed[key] = (event.target as HTMLInputElement).value;
            },
            ...extra,
        });
    const folder = input('data-dir', 'dataDir', {
        readonly: true,
        'aria-describedby': 'data-hint',
    });
    const form = h(
        'form',
        {
            class: 'welcome-form',
            novalidate: true,
            onsubmit: (event: Event) => {
                event.preventDefault();
                void shell.submitWelcome({ ...typed });
            },
        },
        logo(true),
        h('h1', {}, 'Welcome to Landed'),
        h(
            'p',
            { class: 'intro' },
            'Everything runs on this computer: the database, the API, the app and a worker. You are signed in as the Owner. No account, no Docker.',
        ),
        h(
            'div',
            { class: 'field' },
            h('label', { for: 'workspace' }, 'Workspace name'),
            input('workspace', 'workspaceName', {
                required: true,
                maxlength: '100',
                'aria-describedby': 'workspace-hint',
            }),
            h(
                'span',
                { class: 'hint', id: 'workspace-hint' },
                'You can rename it later in Settings.',
            ),
        ),
        h(
            'div',
            { class: 'field' },
            h('label', { for: 'your-name' }, 'Your name'),
            input('your-name', 'yourName', {
                required: true,
                maxlength: '100',
                'aria-describedby': 'name-hint',
            }),
            h('span', { class: 'hint', id: 'name-hint' }, 'Shown on tickets, chats and approvals.'),
        ),
        h(
            'div',
            { class: 'field' },
            h('label', { for: 'data-dir' }, 'Where your data lives'),
            h(
                'div',
                { class: 'folder-row' },
                folder,
                h(
                    'button',
                    {
                        class: 'btn',
                        type: 'button',
                        disabled: creating,
                        onclick: async () => {
                            const picked = await shell.chooseDataFolder();
                            if (picked !== null) {
                                typed.dataDir = picked;
                                (document.getElementById('data-dir') as HTMLInputElement).value =
                                    picked;
                            }
                        },
                    },
                    'Change…',
                ),
            ),
            h(
                'span',
                { class: 'hint', id: 'data-hint' },
                'Database, run folders, pages and logs. About 300 MB to start. Pick a folder that is backed up; avoid synced folders like iCloud Drive or Dropbox.',
            ),
        ),
        state.welcomeError
            ? h('p', { class: 'form-error', role: 'alert' }, state.welcomeError)
            : null,
        h(
            'div',
            { class: 'form-actions' },
            h(
                'button',
                { class: 'btn primary lg', type: 'submit', disabled: creating },
                creating ? 'Creating your workspace…' : 'Start Landed  →',
            ),
            h('span', { class: 'muted' }, 'Next: check Claude Code and git'),
        ),
    );
    const service = (title: string, text: string, status: string) =>
        h(
            'li',
            { class: 'service' },
            statusIcon(status, status === 'done' ? 'Running' : 'Starts next'),
            h('strong', {}, title),
            h('span', {}, text),
        );
    const aside = h(
        'aside',
        { class: 'welcome-aside', 'aria-label': 'Running on this computer' },
        h('div', { class: 'eyebrow' }, 'Running on this computer'),
        h(
            'ul',
            { style: undefined, class: 'services-list' },
            service('Database', `Embedded Postgres 17 on port ${defaults.databasePort}`, 'done'),
            service('API and app', `127.0.0.1:${defaults.appPort} · only this computer`, 'done'),
            service(
                'worker-1',
                'Local worker · terminal allowed',
                creating ? 'running' : 'pending',
            ),
        ),
        h(
            'div',
            { class: 'lock-note' },
            h('span', { 'aria-hidden': 'true' }, '🔒'),
            h(
                'span',
                {},
                'Other machines can’t reach Landed. You can allow your network later in Settings → Desktop, for example to add a worker on another computer.',
            ),
        ),
    );
    return h('div', { class: 'welcome' }, form, aside);
}

function render(state: ShellState): void {
    const focused = document.activeElement?.id;
    root.replaceChildren(
        state.phase === 'welcome' || state.phase === 'creating'
            ? welcomeView(state)
            : startupView(state),
    );
    document.title =
        state.phase === 'welcome' || state.phase === 'creating' ? 'Welcome to Landed' : 'Landed';
    if (focused) document.getElementById(focused)?.focus();
    else if (state.phase === 'welcome')
        (document.getElementById('workspace') as HTMLInputElement | null)?.focus();
}

applyTheme();
shell.onState(render);
void shell.state().then(render);
