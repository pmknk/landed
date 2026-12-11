import type { Clock } from '@landed/kernel';
import type { SkillSettings, SkillSource } from '@landed/contracts';

/** Everything a skill holds, as it is stored. */
interface SkillState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: SkillSettings;
    /** The repository folder it is linked to; null for a workspace skill. */
    readonly source: SkillSource | null;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/** A deep copy, so no caller can change a skill's files behind its back. */
function copyOf(settings: SkillSettings): SkillSettings {
    return { ...settings, files: settings.files.map((file) => ({ ...file })) };
}

/**
 * Know-how an agent can pick up, in Claude Code's format: a folder (its folder name, unique in
 * the workspace) with SKILL.md (name, description and body) and extra files. Its settings are
 * checked by the contract's schema before they reach it. Every save makes a new version.
 */
export class Skill {
    readonly id: string;
    readonly workspaceId: string;
    private _settings: SkillSettings;
    private _source: SkillSource | null;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: SkillState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this._settings = copyOf(state.settings);
        this._source = state.source === null ? null : { ...state.source };
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A new skill of the workspace, at version 1. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: SkillSettings;
        source?: SkillSource | null;
        clock: Clock;
    }): Skill {
        const now = props.clock.now();
        return new Skill({
            id: props.id,
            workspaceId: props.workspaceId,
            settings: props.settings,
            source: props.source ?? null,
            version: 1,
            createdAt: now,
            updatedAt: now,
        });
    }

    /** A skill as it was stored; for repositories only, so no rule is checked. */
    static restore(state: SkillState): Skill {
        return new Skill(state);
    }

    get settings(): SkillSettings {
        return copyOf(this._settings);
    }

    /** The repository folder it is linked to; null for a workspace skill. */
    get source(): SkillSource | null {
        return this._source === null ? null : { ...this._source };
    }

    get folderName(): string {
        return this._settings.folderName;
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

    /**
     * New settings, as the next version. `source` undefined keeps the link as it is; null
     * unlinks it; a source links it (a sync's new commit, or a save to a repository).
     */
    update(settings: SkillSettings, clock: Clock, source?: SkillSource | null): void {
        this._settings = copyOf(settings);
        if (source !== undefined) this._source = source === null ? null : { ...source };
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }
}
