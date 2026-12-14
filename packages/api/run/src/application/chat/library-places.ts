import { parseAgentFile, repoAgentModelOf, type AgentPick } from '@landed/contracts';
import type { Library, LibraryPlaces } from '../../domain/ports/library';
import type { RunRepository } from '../../domain/ports/repositories';
import type { RunWorker } from '../../domain/ports/workers';

// Every agent and skill Ask AI can reuse, wherever it lives: Landed's library, the
// repositories' main branches (`.claude/agents`, `.claude/skills`) and the machines' `~/.claude`
// (workers that show their personal items), as the workers' last scans listed them. Each one
// carries its place (`landed`, `repo:<key>`, `machine:<worker>`) and, for an agent, how a
// pipeline block names it (`use`).

/** An agent file of a repository or a machine, as Ask AI lists it. */
export interface PlacedAgent {
    readonly place: string;
    readonly name: string;
    readonly description: string;
    readonly model: string | null;
    readonly skills: readonly string[];
    readonly tools: readonly string[] | null;
    readonly path: string;
    /** How a pipelineChange's agent block runs it. */
    readonly use: AgentPick;
    /** The worker whose machine has it (machine agents). */
    readonly workerId: string | null;
    readonly repoKey: string | null;
    /** Its text as the last scan read it. */
    readonly text: string;
    readonly scannedAt: string;
}

/** A skill folder of a repository or a machine, as Ask AI lists it. */
export interface PlacedSkill {
    readonly place: string;
    readonly name: string;
    readonly folder: string;
    readonly description: string;
    readonly path: string;
    readonly workerId: string | null;
    readonly repoKey: string | null;
    readonly files: readonly string[];
    readonly scannedAt: string;
}

const EMPTY: LibraryPlaces = { items: [], repoSkills: [], globalSkills: [] };

/** The repository and machine agents and skills of the workspace. */
export async function placedItems(
    library: Library,
    asker: { readonly userId: string; readonly workspaceId: string },
    repositories: readonly Pick<RunRepository, 'id' | 'key'>[],
    workers: readonly Pick<RunWorker, 'id' | 'name' | 'showGlobalSkills'>[],
): Promise<{ agents: PlacedAgent[]; skills: PlacedSkill[] }> {
    const places = (await library.placesOf?.(asker.userId, asker.workspaceId)) ?? EMPTY;
    const repoKey = new Map(repositories.map(({ id, key }) => [id, key]));
    const worker = new Map(workers.map((one) => [one.id, one]));
    // A machine's items count only while its worker shows them (it opted in).
    const shows = (workerId: string) => worker.get(workerId)?.showGlobalSkills === true;
    const agents: PlacedAgent[] = [];
    for (const row of places.items) {
        if (row.item.kind !== 'agent') continue;
        const name = row.item.name;
        const file = parseAgentFile(row.content);
        const common = {
            name,
            description: file.description ?? '',
            model: repoAgentModelOf(file.model) ?? file.model ?? null,
            skills: file.skills,
            tools: file.tools,
            text: row.content,
            scannedAt: row.scannedAt,
        };
        if (row.location === 'repo') {
            const key = repoKey.get(row.placeId);
            if (key === undefined) continue;
            agents.push({
                ...common,
                place: `repo:${key}`,
                path: `${key}/.claude/agents/${name}.md`,
                use: { repo: { repoKey: key, name } },
                workerId: null,
                repoKey: key,
            });
        } else if (shows(row.placeId)) {
            agents.push({
                ...common,
                place: `machine:${worker.get(row.placeId)?.name ?? row.placeId}`,
                path: `~/.claude/agents/${name}.md`,
                use: { machine: { name } },
                workerId: row.placeId,
                repoKey: null,
            });
        }
    }
    const skills: PlacedSkill[] = [];
    for (const skill of places.repoSkills) {
        const key = repoKey.get(skill.repositoryId);
        if (key === undefined) continue;
        skills.push({
            place: `repo:${key}`,
            name: skill.name,
            folder: skill.folder,
            description: skill.description,
            path: `${key}/.claude/skills/${skill.folder}/SKILL.md`,
            workerId: null,
            repoKey: key,
            files: skill.files.map(({ path }) => path),
            scannedAt: skill.scannedAt,
        });
    }
    for (const skill of places.globalSkills) {
        if (!shows(skill.workerId)) continue;
        skills.push({
            place: `machine:${worker.get(skill.workerId)?.name ?? skill.workerId}`,
            name: skill.name,
            folder: skill.folder,
            description: skill.description,
            path: `~/.claude/skills/${skill.folder}/SKILL.md`,
            workerId: skill.workerId,
            repoKey: null,
            files: skill.files.map(({ path }) => path),
            scannedAt: skill.scannedAt,
        });
    }
    return { agents, skills };
}

/** Machine agents by name, with the names of the workers that have each. */
export function machineAgentsOf(agents: readonly PlacedAgent[]): Map<string, string[]> {
    const byName = new Map<string, string[]>();
    for (const agent of agents) {
        if (!('machine' in agent.use)) continue;
        const where = byName.get(agent.name) ?? [];
        where.push(agent.place.slice('machine:'.length));
        byName.set(agent.name, where);
    }
    return byName;
}

/** Repository agents as `<repoKey>/<name>`. */
export function repoAgentsOf(agents: readonly PlacedAgent[]): Set<string> {
    return new Set(
        agents.flatMap((agent) =>
            'repo' in agent.use ? [`${agent.use.repo.repoKey}/${agent.use.repo.name}`] : [],
        ),
    );
}
