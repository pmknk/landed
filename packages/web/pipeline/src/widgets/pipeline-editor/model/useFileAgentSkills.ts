import { useQuery } from '@tanstack/react-query';
import { parseAgentFile, type PipelineNode, type RunEvent } from '@landed/contracts';
import { skillIndexQueries, useFileItemCatalog } from '@landed/web-library';
import { useApiClient } from '@landed/web-shell';
import { useMemo } from 'react';

/** One skill as the map shows it: the shape of the run's skills event. */
export type MapSkill = Extract<RunEvent, { type: 'skills' }>['skills'][number];

/** The skills a machine or repository agent block uses, by the block; undefined when unknown. */
export type FileAgentSkillsOf = (
    node: Extract<PipelineNode, { kind: 'agent' }>,
) => readonly MapSkill[] | undefined;

/**
 * The skills of machine and repository agents, as the map shows them before (and while) a run
 * reports its own: each skill the agent file names (`skills:` — one name, a comma list, `[a, b]`
 * or a YAML list), from the library's index of the files. A machine agent's skill is looked up
 * in `~/.claude/skills` of the workers that have the agent (missing when none has it); a
 * repository agent's in its repository's `.claude/skills` (its main branch). This is the same
 * lookup the worker makes when it runs the step (`apps/cli` `machine-agent.ts`, `repo-agent.ts`).
 */
export function useFileAgentSkills(workspaceId: string): FileAgentSkillsOf {
    const api = useApiClient();
    const catalog = useFileItemCatalog(workspaceId, 'agent');
    const index = useQuery(skillIndexQueries.index(api, workspaceId));
    const rows = catalog.rows ?? [];
    const skills = index.data;
    // Each agent file's skills, by `machine:<name>` or `repo:<key>/<name>`. The catalog's rows
    // are new on every render: the table is kept as text, so the map only redraws on a change.
    const table: Record<string, MapSkill[]> = {};
    const machineFiles = new Map<string, typeof rows>();
    for (const row of rows) {
        if (row.item.kind !== 'agent') continue;
        if (row.location === 'global') {
            machineFiles.set(row.item.name, [...(machineFiles.get(row.item.name) ?? []), row]);
            continue;
        }
        table[`repo:${row.placeName}/${row.item.name}`] = parseAgentFile(row.content).skills.map(
            (folder) => ({
                name: folder,
                repositoryKey: row.placeName,
                branch: null,
                worker: null,
                missing:
                    skills !== undefined &&
                    !skills.repo.some(
                        (skill) => skill.repositoryId === row.placeId && skill.folder === folder,
                    ),
            }),
        );
    }
    for (const [name, files] of machineFiles) {
        const folders = [...new Set(files.flatMap((row) => parseAgentFile(row.content).skills))];
        table[`machine:${name}`] = folders.map((folder) => {
            const having = files.filter((row) =>
                (skills?.global ?? []).some(
                    (skill) => skill.workerId === row.placeId && skill.folder === folder,
                ),
            );
            const shown = having.length > 0 ? having : files;
            return {
                name: folder,
                repositoryKey: null,
                branch: null,
                worker: [...new Set(shown.map((row) => row.placeName))].join(', '),
                // Unknown until the skill index has loaded: not called missing.
                missing: skills !== undefined && having.length === 0,
            };
        });
    }
    const text = JSON.stringify(table);
    return useMemo<FileAgentSkillsOf>(() => {
        const parsed = JSON.parse(text) as Record<string, MapSkill[]>;
        return (node) =>
            node.machineAgent !== null
                ? parsed[`machine:${node.machineAgent.name}`]
                : node.repoAgent !== null
                  ? parsed[`repo:${node.repoAgent.repoKey}/${node.repoAgent.name}`]
                  : undefined;
    }, [text]);
}
