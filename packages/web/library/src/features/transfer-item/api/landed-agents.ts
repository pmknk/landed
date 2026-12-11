import { useQuery } from '@tanstack/react-query';
import { Agent, CreateAgentInput, type SkillRef } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { agentPath, agentQueries, agentsPath } from '../../../entities/agent';
import { useSkillCatalog } from '../../../entities/skill';
import { agentFileNameOf, agentFileOf, mappedAgentOf } from '../model/agent-file';
import type { LandedFiles } from './file-io';
import { TransferFailed } from './skill-io';

/**
 * Landed agents as agent files: each written as Claude Code would read it, and a file saved
 * back as a Landed agent with its name, description, model, tools and skills mapped (the rest
 * kept in its instructions and listed as not mapped).
 */
export function useLandedAgentFiles(workspaceId: string): LandedFiles {
    const api = useApiClient();
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const catalog = useSkillCatalog(workspaceId);
    const folderOf = (ref: SkillRef): string | undefined => catalog.byRef(ref)?.folder;
    const refOf = (folder: string): SkillRef | undefined => {
        const landed = catalog.landed.find((skill) => skill.folder === folder);
        if (landed !== undefined) return landed.ref;
        return catalog.repo.find((skill) => skill.folder === folder)?.ref;
    };
    const list = agents.data?.agents;
    return {
        copies: list?.map((agent) => ({
            id: agent.id,
            name: agentFileNameOf(agent),
            label: agent.name,
            text: agentFileOf(agent, folderOf),
        })),
        unmappedOf: (name, text) => mappedAgentOf(text, name, refOf)?.unmapped ?? [],
        save: async (name, text, existing) => {
            const mapped = mappedAgentOf(text, name, refOf);
            if (mapped === undefined) throw new TransferFailed('invalid');
            const current = existing && list?.find(({ id }) => id === existing.id);
            if (current !== undefined) {
                const saved = await api.put(
                    agentPath(workspaceId, current.id),
                    {
                        ...current,
                        ...mapped.input,
                        template: current.template,
                        version: current.version,
                    },
                    Agent,
                );
                return saved.id;
            }
            const input = CreateAgentInput.safeParse(mapped.input);
            if (!input.success) throw new TransferFailed('invalid');
            return (await api.post(agentsPath(workspaceId), input.data, Agent)).id;
        },
        remove: async (copy) => {
            await api.delete(agentPath(workspaceId, copy.id));
        },
    };
}
