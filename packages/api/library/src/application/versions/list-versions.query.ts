import type { ItemVersionList, LibraryItemKind } from '@landed/contracts';
import {
    AgentNotFound,
    BlockNotFound,
    InstructionNotFound,
    SkillNotFound,
} from '../../domain/library.errors';
import type { InstructionRepository } from '../../domain/ports/instruction.repository';
import type { AgentRepository } from '../../domain/ports/agent.repository';
import type { BlockRepository } from '../../domain/ports/block.repository';
import type { SkillRepository } from '../../domain/ports/skill.repository';
import type { VersionHistory } from '../../domain/ports/version-history';
import type { Workspaces } from '../../domain/ports/workspaces';
import { assertMember } from '../access/library-access';
import { agentOf } from '../agents/agent-lookup';
import { blockOf } from '../blocks/block-lookup';
import { instructionOf } from '../instructions/instruction.use-cases';
import { skillOf } from '../skills/skill-lookup';

const NOT_FOUND = {
    agent: () => new AgentNotFound(),
    skill: () => new SkillNotFound(),
    block: () => new BlockNotFound(),
    instruction: () => new InstructionNotFound(),
} as const;

/** The saved versions of an agent, a skill, a block or an instruction, newest first, for any member. */
export class ListVersions {
    constructor(
        private readonly deps: {
            agents: AgentRepository;
            skills: SkillRepository;
            blocks: BlockRepository;
            instructions?: InstructionRepository;
            history: VersionHistory;
            workspaces: Workspaces;
        },
    ) {}

    async execute(input: {
        userId: string;
        workspaceId: string;
        kind: LibraryItemKind;
        itemId: string;
    }): Promise<ItemVersionList> {
        await assertMember(this.deps.workspaces, input, NOT_FOUND[input.kind]);
        if (input.kind === 'agent') {
            await agentOf(this.deps.agents, { ...input, agentId: input.itemId });
        } else if (input.kind === 'skill') {
            await skillOf(this.deps.skills, { ...input, skillId: input.itemId });
        } else if (input.kind === 'block') {
            await blockOf(this.deps.blocks, { ...input, blockId: input.itemId });
        } else {
            if (this.deps.instructions === undefined) throw new InstructionNotFound();
            await instructionOf(this.deps.instructions, { ...input, instructionId: input.itemId });
        }
        const versions = await this.deps.history.list(input.kind, input.workspaceId, input.itemId);
        return { versions };
    }
}
