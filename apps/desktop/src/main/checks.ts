import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import type { SetupCheck } from '@landed/contracts';
import { log } from './log.js';
import { run } from './processes.js';
import { childEnv, findOnPath, nodeBinary, nodeIsBundled, npmCli, toolsPrefix } from './runtime.js';

// The setup checks: what the local workers need on this computer. Claude Code and git are
// required, gh and uvx optional, Node and npx come with Landed. Only versions, paths and
// whether Claude Code is signed in (and how) are read: never an account, a token or a key.

const firstLine = (text: string) => text.trim().split(/\r?\n/)[0]?.trim() ?? '';
const versionIn = (text: string) => /\d+\.\d+(\.\d+)?/.exec(text)?.[0] ?? firstLine(text);

/** The variables that make `claude` use an API key or a cloud provider instead of a login. */
const API_VARIABLES = [
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'CLAUDE_CODE_USE_BEDROCK',
    'CLAUDE_CODE_USE_VERTEX',
];

async function claudeCheck(): Promise<SetupCheck> {
    const path = findOnPath('claude');
    if (path === null) {
        return {
            id: 'claude',
            required: true,
            status: 'missing',
            found: 'claude not found on PATH',
            signedIn: null,
        };
    }
    const env = childEnv();
    const version = await run(path, ['--version'], { env, timeoutMs: 15_000 });
    const shownVersion = version.code === 0 ? versionIn(version.stdout) : 'unknown version';
    let signedIn: boolean | null = null;
    let how = '';
    if (API_VARIABLES.some((name) => (process.env[name] ?? '').trim() !== '')) {
        signedIn = true;
        how = 'API key';
    } else {
        const status = await run(path, ['auth', 'status', '--json'], {
            env,
            timeoutMs: 15_000,
            cwd: homedir(),
        });
        try {
            const parsed = JSON.parse(status.stdout) as Record<string, unknown>;
            signedIn = parsed['loggedIn'] === true;
            const method = String(parsed['authMethod'] ?? '').toLowerCase();
            const plan =
                typeof parsed['subscriptionType'] === 'string' ? parsed['subscriptionType'] : '';
            if (method.includes('api')) how = 'API key';
            else if (signedIn)
                how = plan
                    ? `Claude ${plan.charAt(0).toUpperCase()}${plan.slice(1)}`
                    : 'Claude account';
        } catch {
            signedIn = null;
        }
    }
    const found = `claude ${shownVersion} found at ${path}`;
    if (signedIn === false)
        return { id: 'claude', required: true, status: 'warn', found, signedIn };
    return {
        id: 'claude',
        required: true,
        status: 'ok',
        found: signedIn === true ? `${found} · signed in${how ? ` (${how})` : ''}` : found,
        signedIn,
    };
}

async function gitCheck(): Promise<SetupCheck> {
    const path = findOnPath('git');
    if (path === null)
        return { id: 'git', required: true, status: 'missing', found: 'git not found' };
    const env = childEnv();
    const version = await run(path, ['--version'], { env });
    const user = await run(path, ['config', '--global', 'user.name'], { env });
    const name = firstLine(user.stdout);
    return {
        id: 'git',
        required: true,
        status: 'ok',
        found: `git ${versionIn(version.stdout)}${name ? ` · user ${name}` : ' · no user.name set'}`,
    };
}

async function ghCheck(): Promise<SetupCheck> {
    const path = findOnPath('gh');
    if (path === null)
        return { id: 'gh', required: false, status: 'missing', found: 'gh not found' };
    const env = childEnv();
    const version = await run(path, ['--version'], { env });
    const auth = await run(path, ['auth', 'status'], { env, timeoutMs: 10_000 });
    return {
        id: 'gh',
        required: false,
        status: auth.code === 0 ? 'ok' : 'warn',
        found: `gh ${versionIn(version.stdout)} · ${auth.code === 0 ? 'signed in to GitHub' : 'not signed in (gh auth login)'}`,
    };
}

async function npxCheck(): Promise<SetupCheck> {
    const env = childEnv();
    const npx = findOnPath('npx');
    const uvx = findOnPath('uvx');
    const parts: string[] = [];
    if (npx !== null) {
        const version = await run(npx, ['--version'], { env });
        parts.push(`npx ${versionIn(version.stdout)}${nodeIsBundled() ? ' (bundled)' : ''}`);
    } else {
        parts.push('npx not found');
    }
    if (uvx !== null) {
        const version = await run(uvx, ['--version'], { env });
        parts.push(`uvx ${versionIn(version.stdout)}`);
    } else {
        parts.push('uvx not found');
    }
    return {
        id: 'npx',
        required: false,
        status:
            npx !== null && uvx !== null ? 'ok' : npx !== null || uvx !== null ? 'warn' : 'missing',
        found: parts.join(' · '),
    };
}

async function nodeCheck(): Promise<SetupCheck> {
    const version = await run(nodeBinary(), ['--version'], { env: childEnv() });
    if (version.code !== 0)
        return { id: 'node', required: true, status: 'missing', found: 'Node not found' };
    return {
        id: 'node',
        required: true,
        status: 'ok',
        found: `${firstLine(version.stdout).replace(/^v/, '')} · ${nodeIsBundled() ? 'bundled with Landed' : 'from PATH (development)'}`,
    };
}

export async function runSetupChecks(): Promise<SetupCheck[]> {
    const checks = await Promise.all([
        claudeCheck(),
        gitCheck(),
        ghCheck(),
        npxCheck(),
        nodeCheck(),
    ]);
    log(`Setup checks: ${checks.map((check) => `${check.id} ${check.status}`).join(', ')}`);
    return checks;
}

/**
 * `npm install -g @anthropic-ai/claude-code` with the bundled Node's npm, into Landed's own
 * tools folder (on the workers' PATH); `onLine` gets its output. Resolves with its exit code.
 */
export function installClaudeCode(onLine: (line: string) => void): Promise<number> {
    const cli = npmCli();
    if (cli === null) {
        onLine('The bundled npm is missing; install Claude Code from its website instead.');
        return Promise.resolve(1);
    }
    const args = [cli, 'install', '-g', '--prefix', toolsPrefix(), '@anthropic-ai/claude-code'];
    onLine(`$ npm install -g @anthropic-ai/claude-code   (into ${toolsPrefix()})`);
    log('Installing Claude Code with the bundled npm.');
    return new Promise((resolve) => {
        const child = spawn(nodeBinary(), args, {
            env: childEnv(),
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        const forward = (chunk: Buffer) => {
            for (const line of chunk.toString('utf8').split(/\r?\n/))
                if (line.trim() !== '') onLine(line);
        };
        child.stdout.on('data', forward);
        child.stderr.on('data', forward);
        child.on('error', (error) => {
            onLine(error.message);
            resolve(1);
        });
        child.on('exit', (code) => resolve(code ?? 1));
    });
}

/**
 * Opens a terminal window running `claude /login`, so the person signs in to Claude Code once
 * on this computer: Terminal on macOS, a new console on Windows, the desktop's terminal on Linux.
 */
export async function openClaudeSignIn(): Promise<boolean> {
    const claude = findOnPath('claude');
    if (claude === null) return false;
    const env = childEnv();
    const detached = (file: string, args: string[]) => {
        const child = spawn(file, args, {
            env,
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
        });
        child.on('error', () => undefined);
        child.unref();
    };
    if (process.platform === 'darwin') {
        const quoted = claude.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        detached('osascript', [
            '-e',
            `tell application "Terminal" to do script "\\"${quoted}\\" /login"`,
            '-e',
            'tell application "Terminal" to activate',
        ]);
        return true;
    }
    if (process.platform === 'win32') {
        detached('cmd.exe', [
            '/c',
            'start',
            '"Sign in to Claude Code"',
            'cmd.exe',
            '/k',
            claude,
            '/login',
        ]);
        return true;
    }
    for (const terminal of [
        'x-terminal-emulator',
        'gnome-terminal',
        'konsole',
        'xfce4-terminal',
        'xterm',
    ]) {
        const path = findOnPath(terminal);
        if (path === null) continue;
        detached(
            path,
            terminal === 'gnome-terminal' ? ['--', claude, '/login'] : ['-e', claude, '/login'],
        );
        return true;
    }
    return false;
}

/** Where each tool's install instructions are. */
export const INSTALL_DOCS: Readonly<Record<SetupCheck['id'], string>> = {
    claude: 'https://docs.claude.com/en/docs/claude-code/setup',
    git: 'https://git-scm.com/downloads',
    gh: 'https://cli.github.com/',
    npx: 'https://docs.astral.sh/uv/getting-started/installation/',
    node: 'https://nodejs.org/',
};
