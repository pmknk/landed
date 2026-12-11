import { useQuery } from '@tanstack/react-query';
import { Instruction, InstructionName } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import {
    instructionPath,
    instructionQueries,
    instructionsPath,
} from '../../../entities/instruction';
import type { LandedFiles } from './file-io';
import { TransferFailed } from './skill-io';

/**
 * Landed instructions as instruction files: a file's text is the instruction's body, so a
 * copy either way keeps all of it (nothing to leave out).
 */
export function useLandedInstructionFiles(workspaceId: string): LandedFiles {
    const api = useApiClient();
    const instructions = useQuery(instructionQueries.list(api, workspaceId));
    const list = instructions.data?.instructions;
    return {
        copies: list?.map((instruction) => ({
            id: instruction.id,
            name: instruction.name,
            label: instruction.name,
            text: instruction.body,
        })),
        unmappedOf: () => [],
        save: async (name, text, existing) => {
            const parsed = InstructionName.safeParse(name);
            if (!parsed.success) throw new TransferFailed('invalid');
            const current = existing && list?.find(({ id }) => id === existing.id);
            if (current !== undefined) {
                const saved = await api.put(
                    instructionPath(workspaceId, current.id),
                    { name: parsed.data, body: text, version: current.version },
                    Instruction,
                );
                return saved.id;
            }
            const made = await api.post(
                instructionsPath(workspaceId),
                { name: parsed.data, body: text },
                Instruction,
            );
            return made.id;
        },
        remove: async (copy) => {
            await api.delete(instructionPath(workspaceId, copy.id));
        },
    };
}
