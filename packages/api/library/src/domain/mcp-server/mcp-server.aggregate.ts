import type { Clock } from '@landed/kernel';
import type { McpServerSettings, McpServerTool } from '@landed/contracts';

/** What its last "Test connection" found: the tools listed, or why it failed, and when. */
export interface McpServerCheck {
    readonly tools: readonly McpServerTool[] | null;
    readonly toolsCheckedAt: Date | null;
    readonly toolsError: string | null;
    readonly toolsErrorAt: Date | null;
}

interface McpServerState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: McpServerSettings;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    readonly check: McpServerCheck;
}

const NOT_CHECKED: McpServerCheck = {
    tools: null,
    toolsCheckedAt: null,
    toolsError: null,
    toolsErrorAt: null,
};

/**
 * A whole MCP server agents may use: how a worker starts or reaches it (its secrets by name)
 * and the tools its last "Test connection" listed. Its settings are checked by the contract's
 * schema before they reach it. Every save makes a new version; a test's result is not a save.
 */
export class McpServer {
    readonly id: string;
    readonly workspaceId: string;
    private _settings: McpServerSettings;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;
    private _check: McpServerCheck;

    private constructor(state: McpServerState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this._settings = { ...state.settings };
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
        this._check = state.check;
    }

    /** A new server of the workspace, at version 1, never tested. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: McpServerSettings;
        clock: Clock;
    }): McpServer {
        const now = props.clock.now();
        return new McpServer({
            ...props,
            version: 1,
            createdAt: now,
            updatedAt: now,
            check: NOT_CHECKED,
        });
    }

    /** A server as it was stored; for repositories only, so no rule is checked. */
    static restore(state: McpServerState): McpServer {
        return new McpServer(state);
    }

    get settings(): McpServerSettings {
        return { ...this._settings };
    }

    get version(): number {
        return this._version;
    }

    get createdAt(): Date {
        return new Date(this.createdAtMs);
    }

    get updatedAt(): Date {
        return new Date(this.updatedAtMs);
    }

    get check(): McpServerCheck {
        return this._check;
    }

    /** New settings, as the next version. The tools found stay until the next test. */
    update(settings: McpServerSettings, clock: Clock): void {
        this._settings = { ...settings };
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }

    /** A "Test connection" listed these tools: they replace the ones kept, the error goes. */
    toolsFound(tools: readonly McpServerTool[], at: Date): void {
        this._check = {
            tools: [...tools],
            toolsCheckedAt: at,
            toolsError: null,
            toolsErrorAt: null,
        };
    }

    /** A "Test connection" failed: the tools found before stay, with the error beside them. */
    testFailed(error: string, at: Date): void {
        this._check = { ...this._check, toolsError: error, toolsErrorAt: at };
    }
}
