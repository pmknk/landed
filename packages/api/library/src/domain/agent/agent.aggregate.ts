import type { Clock } from '@landed/kernel';
import {
    sameInstructionRef,
    type InstructionRef,
    sameSkillRef,
    type AgentSettings,
    type AgentTemplate,
    type SkillRef,
} from '@landed/contracts';

/** Everything an agent holds, as it is stored. */
interface AgentState {
    readonly id: string;
    readonly workspaceId: string;
    readonly settings: AgentSettings;
    readonly template: AgentTemplate | null;
    readonly version: number;
    readonly createdAt: Date;
    readonly updatedAt: Date;
    /** While it may run every command: who turned that on (their name then), and when. */
    readonly commandsAllowed: CommandsAllowed | null;
}

/** Who turned "All commands" on, by name as they were then, and when. */
export interface CommandsAllowed {
    readonly by: string;
    readonly at: Date;
}

/** A deep copy, so no caller can change an agent's lists behind its back. */
function copyOf(settings: AgentSettings): AgentSettings {
    return {
        ...settings,
        commands: [...settings.commands],
        sites: [...settings.sites],
        tools: [...settings.tools],
        skills: settings.skills.map((ref) => ({ ...ref })),
        milestones: settings.milestones.map((milestone) => ({
            ...milestone,
            fields: milestone.fields.map((field) => ({ ...field })),
        })),
        rules: settings.rules.map((rule) => ({
            ...rule,
            inputs: rule.inputs.map((input) => ({ ...input })),
        })),
        checks: settings.checks.map((check) =>
            check.kind === 'fields' ? { ...check, fields: [...check.fields] } : { ...check },
        ),
    };
}

/** Each entry once, in the order first given. */
const unique = (values: readonly string[]): string[] => [...new Set(values)];

/** The settings as kept: the lists without repeats. */
function normalized(settings: AgentSettings): AgentSettings {
    return {
        ...copyOf(settings),
        commands: unique(settings.commands),
        sites: unique(settings.sites),
        tools: unique(settings.tools),
        skills: settings.skills.filter(
            (ref, index) =>
                settings.skills.findIndex((other) => sameSkillRef(ref, other)) === index,
        ),
    };
}

/**
 * A role a pipeline step runs: its instructions, model, what it can use on the worker, its
 * skills and limits. Its settings are checked by the contract's schema before they reach it.
 * Every save makes a new version; an agent copied from a Landed agent keeps its template.
 */
export class Agent {
    readonly id: string;
    readonly workspaceId: string;
    readonly template: AgentTemplate | null;
    private _settings: AgentSettings;
    private _version: number;
    private readonly createdAtMs: number;
    private updatedAtMs: number;
    private _commandsAllowed: CommandsAllowed | null;

    private constructor(state: AgentState) {
        this.id = state.id;
        this.workspaceId = state.workspaceId;
        this.template = state.template;
        this._settings = copyOf(state.settings);
        this._version = state.version;
        this.createdAtMs = state.createdAt.getTime();
        this.updatedAtMs = state.updatedAt.getTime();
        this._commandsAllowed =
            state.settings.commandsMode === 'all' ? state.commandsAllowed : null;
    }

    /** A new agent of the workspace, at version 1. */
    static create(props: {
        id: string;
        workspaceId: string;
        settings: AgentSettings;
        template: AgentTemplate | null;
        clock: Clock;
        /** The name of who creates it, recorded when it may run every command. */
        by: string;
    }): Agent {
        const now = props.clock.now();
        return new Agent({
            id: props.id,
            workspaceId: props.workspaceId,
            settings: normalized(props.settings),
            template: props.template,
            version: 1,
            createdAt: now,
            updatedAt: now,
            commandsAllowed: { by: props.by, at: now },
        });
    }

    /** An agent as it was stored; for repositories only, so no rule is checked. */
    static restore(state: AgentState): Agent {
        return new Agent(state);
    }

    get settings(): AgentSettings {
        return copyOf(this._settings);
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

    /** While it may run every command: who turned that on, and when; null otherwise. */
    get commandsAllowed(): CommandsAllowed | null {
        return this._commandsAllowed === null
            ? null
            : { by: this._commandsAllowed.by, at: new Date(this._commandsAllowed.at) };
    }

    /** Whether these settings would turn "All commands" on: it is off now, on in them. */
    turnsOnAllCommands(settings: AgentSettings): boolean {
        return this._settings.commandsMode !== 'all' && settings.commandsMode === 'all';
    }

    /**
     * New settings, as the next version. Turning "All commands" on records `by` and the time;
     * turning it off forgets them; keeping it on keeps who turned it on.
     */
    update(settings: AgentSettings, clock: Clock, by: string | null = null): void {
        const now = clock.now();
        if (settings.commandsMode !== 'all') this._commandsAllowed = null;
        else if (this.turnsOnAllCommands(settings)) {
            this._commandsAllowed = { by: by ?? 'unknown', at: now };
        }
        this._settings = normalized(settings);
        this._version += 1;
        this.updatedAtMs = now.getTime();
    }

    /** Whether it lists the skill. */
    usesSkill(ref: SkillRef): boolean {
        return this._settings.skills.some((one) => sameSkillRef(one, ref));
    }

    /** The skill was deleted: the agent stops listing it, as the next version. */
    dropSkill(ref: SkillRef, clock: Clock): void {
        if (!this.usesSkill(ref)) return;
        this.update(
            {
                ...this._settings,
                skills: this._settings.skills.filter((one) => !sameSkillRef(one, ref)),
            },
            clock,
        );
    }

    /** Whether it attaches the instruction. */
    usesInstruction(ref: InstructionRef): boolean {
        return this._settings.instructionRefs.some((one) => sameInstructionRef(one, ref));
    }

    /** The instruction was deleted: the agent stops attaching it, as the next version. */
    dropInstruction(ref: InstructionRef, clock: Clock): void {
        if (!this.usesInstruction(ref)) return;
        this.update(
            {
                ...this._settings,
                instructionRefs: this._settings.instructionRefs.filter(
                    (one) => !sameInstructionRef(one, ref),
                ),
            },
            clock,
        );
    }

    /** Whether it attaches the MCP server. */
    usesMcpServer(serverId: string): boolean {
        return this._settings.mcpServers.some((one) => one.serverId === serverId);
    }

    /** The MCP server was deleted: the agent stops attaching it, as the next version. */
    dropMcpServer(serverId: string, clock: Clock): void {
        if (!this.usesMcpServer(serverId)) return;
        this.update(
            {
                ...this._settings,
                mcpServers: this._settings.mcpServers.filter((one) => one.serverId !== serverId),
            },
            clock,
        );
    }

    /** Whether it may call the block as a tool, or one of its rules or checks runs it. */
    usesTool(blockId: string): boolean {
        return (
            this._settings.tools.includes(blockId) ||
            this._settings.rules.some((rule) => rule.blockId === blockId) ||
            this._settings.checks.some(
                (check) => check.kind === 'script' && check.blockId === blockId,
            )
        );
    }

    /**
     * The block was deleted: the agent stops listing it as a tool, and drops the rules and
     * checks that ran it, as the next version.
     */
    dropTool(blockId: string, clock: Clock): void {
        if (!this.usesTool(blockId)) return;
        this.update(
            {
                ...this._settings,
                tools: this._settings.tools.filter((id) => id !== blockId),
                rules: this._settings.rules.filter((rule) => rule.blockId !== blockId),
                checks: this._settings.checks.filter(
                    (check) => check.kind !== 'script' || check.blockId !== blockId,
                ),
            },
            clock,
        );
    }
}
