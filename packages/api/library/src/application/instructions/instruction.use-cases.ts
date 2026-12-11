import type { Clock, IdGenerator } from '@landed/kernel';
import {
    InstructionId,
    type CreateInstructionInput,
    type Instruction as InstructionView,
    type InstructionList,
    type UpdateInstructionInput,
} from '@landed/contracts';
import { Instruction } from '../../domain/instruction/instruction.aggregate';
import { ConcurrencyError, InstructionNotFound } from '../../domain/library.errors';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { InstructionRepository } from '../../domain/ports/instruction.repository';
import type { People } from '../../domain/ports/people';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor, assertMember } from '../access/library-access';
import { recordVersion } from '../versions/record-version';

/** The instruction as the web app reads it. */
export function instructionViewOf(instruction: Instruction): InstructionView {
    return {
        ...instruction.settings,
        id: instruction.id,
        version: instruction.version,
        createdAt: instruction.createdAt.toISOString(),
        updatedAt: instruction.updatedAt.toISOString(),
    };
}

/** The workspace's instruction with this id; throws `InstructionNotFound` when it has none. */
export async function instructionOf(
    instructions: InstructionRepository,
    input: { workspaceId: string; instructionId: string },
): Promise<Instruction> {
    // Postgres would fail on a malformed id with its own error (22P02).
    if (!InstructionId.safeParse(input.instructionId).success) throw new InstructionNotFound();
    const instruction = await instructions.get(input.workspaceId, input.instructionId);
    if (instruction === null) throw new InstructionNotFound();
    return instruction;
}

const notFound = () => new InstructionNotFound();

/** A workspace's instructions, by name, for any of its members. */
export class ListInstructions {
    constructor(
        private readonly deps: { instructions: InstructionRepository; workspaces: Workspaces },
    ) {}

    async execute(input: { userId: string; workspaceId: string }): Promise<InstructionList> {
        await assertMember(this.deps.workspaces, input, notFound);
        const instructions = await this.deps.instructions.listByWorkspace(input.workspaceId);
        return { instructions: instructions.map(instructionViewOf) };
    }
}

/** One instruction of a workspace, for any of its members. */
export class GetInstruction {
    constructor(
        private readonly deps: { instructions: InstructionRepository; workspaces: Workspaces },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        instructionId: string;
    }): Promise<InstructionView> {
        await assertMember(this.deps.workspaces, input, notFound);
        return instructionViewOf(await instructionOf(this.deps.instructions, input));
    }
}

/**
 * An Owner or an Admin adds an instruction to the workspace. A name another instruction has is
 * refused with `InstructionNameTaken` (by the repository).
 */
export class CreateInstruction {
    constructor(
        private readonly deps: {
            instructions: InstructionRepository;
            workspaces: Workspaces;
            ids: IdGenerator;
            clock: Clock;
            history?: VersionHistory;
            people?: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        instruction: CreateInstructionInput;
    }): Promise<InstructionView> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const instruction = Instruction.create({
            id: this.deps.ids.next(),
            workspaceId: input.workspaceId,
            settings: input.instruction,
            clock: this.deps.clock,
        });
        await this.deps.instructions.add(instruction);
        const view = instructionViewOf(instruction);
        await recordVersion(this.deps, 'instruction', input, view);
        return view;
    }
}

/**
 * An Owner or an Admin saves an instruction as its next version; a save of a version that is
 * not the stored one is refused with `ConcurrencyError`.
 */
export class UpdateInstruction {
    constructor(
        private readonly deps: {
            instructions: InstructionRepository;
            workspaces: Workspaces;
            clock: Clock;
            history?: VersionHistory;
            people?: People;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        instructionId: string;
        instruction: UpdateInstructionInput;
    }): Promise<InstructionView> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const instruction = await instructionOf(this.deps.instructions, input);
        const { version, ...settings } = input.instruction;
        if (instruction.version !== version) throw new ConcurrencyError();
        instruction.update(settings, this.deps.clock);
        await this.deps.instructions.save(instruction, version);
        const view = instructionViewOf(instruction);
        await recordVersion(this.deps, 'instruction', input, view);
        return view;
    }
}

/**
 * An Owner or an Admin removes an instruction from the workspace. Every agent that attached
 * it stops attaching it, each as its next version.
 */
export class DeleteInstruction {
    constructor(
        private readonly deps: {
            instructions: InstructionRepository;
            agents: AgentRepository;
            workspaces: Workspaces;
            clock: Clock;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        instructionId: string;
    }): Promise<void> {
        await assertEditor(this.deps.workspaces, input, notFound);
        const instruction = await instructionOf(this.deps.instructions, input);
        const ref = { kind: 'landed', instructionId: instruction.id } as const;
        for (const agent of await this.deps.agents.listByWorkspace(input.workspaceId)) {
            if (!agent.usesInstruction(ref)) continue;
            const version = agent.version;
            agent.dropInstruction(ref, this.deps.clock);
            await this.deps.agents.save(agent, version);
        }
        await this.deps.instructions.delete(instruction);
    }
}
