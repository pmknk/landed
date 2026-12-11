import {
    UpdateAgentInput,
    UpdateBlockInput,
    UpdateInstructionInput,
    UpdateSkillInput,
    type Agent,
    type Block,
    type Instruction,
    type LibraryItemKind,
    type Skill,
} from '@landed/contracts';
import {
    AgentNotFound,
    BlockNotFound,
    InstructionNotFound,
    SkillNotFound,
    VersionNotFound,
} from '../../domain/library.errors';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertEditor } from '../access/library-access';
import type { UpdateAgent } from '../agents/update-agent.use-case';
import type { UpdateBlock } from '../blocks/update-block.use-case';
import type { UpdateInstruction } from '../instructions/instruction.use-cases';
import type { UpdateSkill } from '../skills/update-skill.use-case';

const NOT_FOUND = {
    agent: () => new AgentNotFound(),
    skill: () => new SkillNotFound(),
    block: () => new BlockNotFound(),
    instruction: () => new InstructionNotFound(),
} as const;

/**
 * An Owner or an Admin restores an earlier version of an agent, a skill, a block or an instruction: its
 * settings are saved as the next version, as any save is (so nothing is lost, and the save
 * names the current version, refused with `ConcurrencyError` when the item moved on). A
 * version that was never saved, or that no longer fits the item's settings, is refused with
 * `VersionNotFound`.
 */
export class RestoreVersion {
    constructor(
        private readonly deps: {
            history: VersionHistory;
            workspaces: Workspaces;
            updateAgent: UpdateAgent;
            updateSkill: UpdateSkill;
            updateBlock: UpdateBlock;
            updateInstruction?: UpdateInstruction;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        kind: LibraryItemKind;
        itemId: string;
        /** The version to restore. */
        restore: number;
        /** The item's current version, as the person saw it. */
        current: number;
    }): Promise<Agent | Skill | Block | Instruction> {
        await assertEditor(this.deps.workspaces, input, NOT_FOUND[input.kind]);
        const entry = await this.deps.history.get(
            input.kind,
            input.workspaceId,
            input.itemId,
            input.restore,
        );
        if (entry === null) throw new VersionNotFound();
        const settings = { ...entry.snapshot, version: input.current };
        const { userId, workspaceId, itemId } = input;
        switch (input.kind) {
            case 'agent': {
                const agent = UpdateAgentInput.safeParse(settings);
                if (!agent.success) throw new VersionNotFound();
                return this.deps.updateAgent.execute({
                    userId,
                    workspaceId,
                    agentId: itemId,
                    agent: agent.data,
                });
            }
            case 'skill': {
                const skill = UpdateSkillInput.safeParse(settings);
                if (!skill.success) throw new VersionNotFound();
                return this.deps.updateSkill.execute({
                    userId,
                    workspaceId,
                    skillId: itemId,
                    skill: skill.data,
                });
            }
            case 'block': {
                const block = UpdateBlockInput.safeParse(settings);
                if (!block.success) throw new VersionNotFound();
                return this.deps.updateBlock.execute({
                    userId,
                    workspaceId,
                    blockId: itemId,
                    block: block.data,
                });
            }
            case 'instruction': {
                const instruction = UpdateInstructionInput.safeParse(settings);
                if (!instruction.success || this.deps.updateInstruction === undefined) {
                    throw new VersionNotFound();
                }
                return this.deps.updateInstruction.execute({
                    userId,
                    workspaceId,
                    instructionId: itemId,
                    instruction: instruction.data,
                });
            }
        }
    }
}
