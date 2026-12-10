import type { Clock } from '@landed/kernel';
import type { ProjectSettings } from '@landed/contracts';

/** Everything a project holds, as it is stored. */
interface ProjectState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: ProjectSettings;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/**
 * A project of the workspace: a process, with its name, its key (the start of its ticket ids,
 * unique in the workspace), its default repositories (workspace repositories by id, the first
 * primary; none for work without code), its ticket types and a description. Its settings are
 * checked by the contract's schema, and its repositories by the use case, before they reach
 * it. Every save makes a new version.
 */
export class Project {
    readonly id: string;
    readonly workspaceId: string;
    private _settings: ProjectSettings;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: ProjectState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this._settings = { ...state.settings };
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A new project of the workspace, at version 1. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: ProjectSettings;
        clock: Clock;
    }): Project {
        const now = props.clock.now();
        return new Project({
            id: props.id,
            workspaceId: props.workspaceId,
            settings: props.settings,
            version: 1,
            createdAt: now,
            updatedAt: now,
        });
    }

    /** A project as it was stored; for repositories only, so no rule is checked. */
    static restore(state: ProjectState): Project {
        return new Project(state);
    }

    get settings(): ProjectSettings {
        return { ...this._settings };
    }

    get repositoryIds(): readonly string[] {
        return this._settings.repositoryIds;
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

    /** New settings, as the next version. */
    update(settings: ProjectSettings, clock: Clock): void {
        this._settings = { ...settings };
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }
}
