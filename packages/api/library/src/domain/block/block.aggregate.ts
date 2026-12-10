import type { Clock } from '@landed/kernel';
import type { BlockKind, BlockSettings } from '@landed/contracts';

/** Everything a block holds, as it is stored. */
interface BlockState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: BlockSettings;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
}

/** A deep copy, so no caller can change a block's lists behind its back. */
const copyOf = (settings: BlockSettings): BlockSettings => structuredClone(settings);

/**
 * A reusable pipeline piece: an HTTP request or a script that runs on a worker, with inputs,
 * outputs picked by the answer's status or the script's exit code, and whether agents may call
 * it as a tool. Its settings are checked by the contract's schema before they reach it. Its
 * kind is set when it is made; every save makes a new version. It names the worker secrets it
 * reads, never their values.
 */
export class Block {
    readonly id: string;
    readonly workspaceId: string;
    private _settings: BlockSettings;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;

    private constructor(state: BlockState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this._settings = copyOf(state.settings);
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
    }

    /** A new block of the workspace, at version 1. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: BlockSettings;
        clock: Clock;
    }): Block {
        const now = props.clock.now();
        return new Block({
            id: props.id,
            workspaceId: props.workspaceId,
            settings: props.settings,
            version: 1,
            createdAt: now,
            updatedAt: now,
        });
    }

    /** A block as it was stored; for repositories only, so no rule is checked. */
    static restore(state: BlockState): Block {
        return new Block(state);
    }

    get settings(): BlockSettings {
        return copyOf(this._settings);
    }

    get kind(): BlockKind {
        return this._settings.kind;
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

    /** New settings of the same kind, as the next version. */
    update(settings: BlockSettings, clock: Clock): void {
        this._settings = copyOf(settings);
        this._version += 1;
        this.updatedAtMs = clock.now().getTime();
    }
}
