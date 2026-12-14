import { skillMarkdownOf, testEnvironmentOf, type TestEnvironment } from '@landed/contracts';
import type { SkillIndexRepository } from '../../domain/ports/skill-index';
import type { SkillRepository } from '../../domain/ports/skill.repository';

/** A test environment and where its skill lives, by id: a Landed skill, a repository, a worker. */
export interface PlacedTestEnvironment {
    readonly environment: TestEnvironment;
    readonly place:
        | { readonly kind: 'landed'; readonly skillId: string }
        | { readonly kind: 'repo'; readonly repositoryId: string }
        | { readonly kind: 'machine'; readonly workerId: string };
    readonly folder: string;
}

/**
 * The workspace's test environments: its skills whose front matter says
 * `kind: test-environment` (contracts `testing/test-environment.ts`) — Landed skills read whole,
 * repository and machine skills as their last scan read them. For Landed's own work (the
 * testing context's tools and pages), never a person's request.
 */
export class ListTestEnvironments {
    constructor(
        private readonly deps: { skills: SkillRepository; index: SkillIndexRepository },
    ) {}

    async execute(workspaceId: string): Promise<PlacedTestEnvironment[]> {
        const [skills, index] = await Promise.all([
            this.deps.skills.listByWorkspace(workspaceId),
            this.deps.index.list(workspaceId),
        ]);
        const landed = skills.flatMap((skill): PlacedTestEnvironment[] => {
            const environment = testEnvironmentOf(
                skillMarkdownOf(skill.settings),
                skill.settings.folderName,
            );
            return environment === null
                ? []
                : [
                      {
                          environment,
                          place: { kind: 'landed', skillId: skill.id },
                          folder: skill.settings.folderName,
                      },
                  ];
        });
        const repo = index.repo.flatMap((skill): PlacedTestEnvironment[] =>
            skill.environment === null
                ? []
                : [
                      {
                          environment: skill.environment,
                          place: { kind: 'repo', repositoryId: skill.repositoryId },
                          folder: skill.folder,
                      },
                  ],
        );
        const machine = index.global.flatMap((skill): PlacedTestEnvironment[] =>
            skill.environment === null
                ? []
                : [
                      {
                          environment: skill.environment,
                          place: { kind: 'machine', workerId: skill.workerId },
                          folder: skill.folder,
                      },
                  ],
        );
        return [...landed, ...repo, ...machine];
    }
}
