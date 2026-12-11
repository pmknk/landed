import type { Clock } from '@landed/kernel';
import type { SkillSettings } from '@landed/contracts';

/** Everything a skill holds, as it is stored. */
interface SkillState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: SkillSettings;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/** A deep copy, so no caller can change a skill's files behind its back. */
function copyOf(settings: SkillSettings): SkillSettings {
    return {
        ...settings,
        files: settings.files.map((file) => ({
            ...file,
            blob: file.blob === null ? null : { ...file.blob },
        })),
    };
}

/**
 * Know-how an agent can pick up, in Claude Code's format: a folder (its folder name, unique in
 * the workspace) with SKILL.md (name, description and body) and extra files, in folders of
 * their own, text or binary (whose bytes are stored apart, by SHA-256), each maybe executable. Its settings are
 * checked by the contract's schema before they reach it. Every save makes a new version.
 */
export class Skill {
    readonly id: string;
    readonly workspaceId: string;
    private _settings: SkillSettings;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: SkillState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this._settings = copyOf(state.settings);
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A new skill of the workspace, at version 1. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: SkillSettings;
        clock: Clock;
    }): Skill {
        const now = props.clock.now();
        return new Skill({
            id: props.id,
            workspaceId: props.workspaceId,
            settings: props.settings,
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

    /** The binary files' bytes it names, by SHA-256, each once. */
    get blobShas(): string[] {
        return [
            ...new Set(this._settings.files.flatMap(({ blob }) => (blob ? [blob.sha256] : []))),
        ];
    }

    /** New settings, as the next version. */
    update(settings: SkillSettings, clock: Clock): void {
        this._settings = copyOf(settings);
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }
}
