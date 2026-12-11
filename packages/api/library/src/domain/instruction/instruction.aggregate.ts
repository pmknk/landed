import type { Clock } from '@landed/kernel';
import type { InstructionSettings } from '@landed/contracts';

interface InstructionState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: InstructionSettings;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/**
 * Standing guidance agents work by: a name (unique in the workspace, a rule file's name) and
 * a Markdown body. Its settings are checked by the contract's schema before they reach it.
 * Every save makes a new version.
 */
export class Instruction {
    readonly id: string;
    readonly workspaceId: string;
    private _settings: InstructionSettings;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: InstructionState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this._settings = { ...state.settings };
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A new instruction of the workspace, at version 1. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: InstructionSettings;
        clock: Clock;
    }): Instruction {
        const now = props.clock.now();
        return new Instruction({ ...props, version: 1, createdAt: now, updatedAt: now });
    }

    /** An instruction as it was stored; for repositories only, so no rule is checked. */
    static restore(state: InstructionState): Instruction {
        return new Instruction(state);
    }

    get settings(): InstructionSettings {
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

    /** New settings, as the next version. */
    update(settings: InstructionSettings, clock: Clock): void {
        this._settings = { ...settings };
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }
}
