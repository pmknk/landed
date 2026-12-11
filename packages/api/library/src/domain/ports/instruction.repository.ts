import type { Instruction } from '../instruction/instruction.aggregate';

/** Stores a workspace's instructions. A name is unique in its workspace. */
export interface InstructionRepository {
    /** Stores a new instruction; throws `InstructionNameTaken` when another has its name. */
    add(instruction: Instruction): Promise<void>;

    /**
     * Writes it if the stored one is still at `expectedVersion`; throws `ConcurrencyError` when
     * it is not, `InstructionNameTaken` when another has its name.
     */
    save(instruction: Instruction, expectedVersion: number): Promise<void>;

    /** Removes it. Removing a removed instruction does nothing. */
    delete(instruction: Instruction): Promise<void>;

    /** The workspace's instruction with this id; null when the workspace has none. */
    get(workspaceId: string, instructionId: string): Promise<Instruction | null>;

    /** The workspace's instructions, by name. */
    listByWorkspace(workspaceId: string): Promise<Instruction[]>;
}
