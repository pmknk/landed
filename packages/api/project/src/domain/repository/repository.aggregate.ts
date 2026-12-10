import type { Clock } from '@landed/kernel';
import type { RepositoryLocation, RepositorySettings } from '@landed/contracts';

/** Everything a workspace repository holds, as it is stored. */
interface RepositoryState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: RepositorySettings;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

const copyOf = (settings: RepositorySettings): RepositorySettings => ({
    ...settings,
    locations: settings.locations.map((location) => ({ ...location })),
});

/**
 * A Git repository of the workspace: its key (unique in the workspace, by which projects,
 * blocks and tickets name it), a name, its main branch, its remote URL when known, and the
 * folders it is cloned in on the workspace's workers, at most one per worker. Its settings are
 * checked by the contract's schema, and its workers by the use case, before they reach it.
 * Every save makes a new version.
 */
export class Repository {
    readonly id: string;
    readonly workspaceId: string;
    private _settings: RepositorySettings;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: RepositoryState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this._settings = copyOf(state.settings);
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A new repository of the workspace, at version 1. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: RepositorySettings;
        clock: Clock;
    }): Repository {
        const now = props.clock.now();
        return new Repository({
            id: props.id,
            workspaceId: props.workspaceId,
            settings: props.settings,
            version: 1,
            createdAt: now,
            updatedAt: now,
        });
    }

    /** A repository as it was stored; for stores only, so no rule is checked. */
    static restore(state: RepositoryState): Repository {
        return new Repository(state);
    }

    get settings(): RepositorySettings {
        return copyOf(this._settings);
    }

    get key(): string {
        return this._settings.key;
    }

    get locations(): readonly RepositoryLocation[] {
        return this._settings.locations;
    }

    /** Its folder on the worker; null when it is not cloned there. */
    folderOn(workerId: string): string | null {
        return this._settings.locations.find((one) => one.workerId === workerId)?.folder ?? null;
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
    update(settings: RepositorySettings, clock: Clock): void {
        this._settings = copyOf(settings);
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }
}
