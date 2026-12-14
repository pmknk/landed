import type {
    CreatedWorkspace,
    DesktopSession,
    IssuedWorkerToken,
    WorkerList,
} from '@landed/contracts';
import { apiOrigin, desktopSecret } from './api-server.js';
import { maskSecret } from './log.js';

// The main process's own calls to the local API, as the local Owner: it creates the account
// and workspace on the welcome screen, starts sessions with the desktop secret, and makes and
// removes local workers' tokens. Every state-changing call carries the app's Origin, as the
// browser would; the session token goes in the cookie and is never logged.

const SESSION_COOKIE = '__Host-landed_session';

export class LocalApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: string | null,
    ) {
        super(`The local API answered ${status}${code === null ? '' : ` (${code})`}`);
        this.name = 'LocalApiError';
    }
}

export class LocalApi {
    private token: string | null = null;

    constructor(private readonly port: number) {}

    private get origin(): string {
        return apiOrigin(this.port);
    }

    private async call<T>(
        method: string,
        path: string,
        body?: unknown,
        headers: Record<string, string> = {},
    ): Promise<{ status: number; json: T | null; setCookie: string[] }> {
        const response = await fetch(`${this.origin}/api${path}`, {
            method,
            headers: {
                Origin: this.origin,
                Accept: 'application/json',
                ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
                ...(this.token === null ? {} : { Cookie: `${SESSION_COOKIE}=${this.token}` }),
                ...headers,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(20_000),
        });
        const text = await response.text();
        let json: unknown = null;
        try {
            json = text === '' ? null : JSON.parse(text);
        } catch {
            json = null;
        }
        if (!response.ok) {
            const code =
                typeof json === 'object' &&
                json !== null &&
                typeof (json as { code?: unknown }).code === 'string'
                    ? (json as { code: string }).code
                    : null;
            throw new LocalApiError(response.status, code);
        }
        return {
            status: response.status,
            json: json as T | null,
            setCookie: response.headers.getSetCookie(),
        };
    }

    /** Creates the local Owner's account; its password is random and never kept. */
    async signUp(name: string, email: string, password: string): Promise<void> {
        const { setCookie } = await this.call<null>('POST', '/auth/sign-up', {
            name,
            email,
            password,
        });
        const cookie = setCookie.find((value) => value.startsWith(`${SESSION_COOKIE}=`));
        const token = cookie?.slice(SESSION_COOKIE.length + 1).split(';')[0];
        if (!token) throw new Error('The sign-up answered without a session.');
        maskSecret(token);
        this.token = token;
    }

    /** Starts a session for the local Owner with the desktop secret. */
    async desktopSession(email: string): Promise<DesktopSession> {
        const { json } = await this.call<DesktopSession>(
            'POST',
            '/desktop/session',
            { email },
            { 'X-Landed-Desktop-Secret': desktopSecret },
        );
        if (json === null) throw new Error('The desktop session answered nothing.');
        maskSecret(json.token);
        this.token = json.token;
        return json;
    }

    async createWorkspace(name: string): Promise<CreatedWorkspace> {
        const { json } = await this.call<CreatedWorkspace>('POST', '/workspaces', { name });
        if (json === null) throw new Error('Creating the workspace answered nothing.');
        return json;
    }

    async createWorker(workspaceId: string, name: string): Promise<IssuedWorkerToken> {
        const { json } = await this.call<IssuedWorkerToken>(
            'POST',
            `/workspaces/${encodeURIComponent(workspaceId)}/workers`,
            { name },
        );
        if (json === null) throw new Error('Creating the worker answered nothing.');
        maskSecret(json.token);
        return json;
    }

    async deleteWorker(workspaceId: string, workerId: string): Promise<void> {
        await this.call(
            'DELETE',
            `/workspaces/${encodeURIComponent(workspaceId)}/workers/${encodeURIComponent(workerId)}`,
        );
    }

    async workers(workspaceId: string): Promise<WorkerList> {
        const { json } = await this.call<WorkerList>(
            'GET',
            `/workspaces/${encodeURIComponent(workspaceId)}/workers`,
        );
        return json ?? { workers: [] };
    }
}
