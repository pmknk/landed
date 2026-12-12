import { useQuery } from '@tanstack/react-query';
import { memoryScopeKey, type MemoryScope } from '@landed/contracts';
import { projectQueries, repositoryQueries } from '@landed/web-projects';
import { useApiClient } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** One scope a memory can have, as a select offers it. */
export interface MemoryScopeOption {
    /** `memoryScopeKey(scope)`. */
    readonly value: string;
    readonly scope: MemoryScope;
    /** "Workspace", "Project · web-app", "Repository · web". */
    readonly label: string;
}

/**
 * The scopes of the workspace — the workspace, each project and each repository — with their
 * labels, and the label of any scope (an unknown project or repository by its id or key).
 */
export function useMemoryScopes(workspaceId: string) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const projects = useQuery(projectQueries.list(api, workspaceId));
    const repositories = useQuery(repositoryQueries.list(api, workspaceId));
    const projectName = (id: string): string =>
        projects.data?.projects.find((project) => project.id === id)?.name ?? id;
    const labelOf = (scope: MemoryScope): string => {
        switch (scope.kind) {
            case 'workspace':
                return t('memory.scope.workspace');
            case 'project':
                return t('memory.scope.project', { name: projectName(scope.projectId) });
            case 'repository':
                return t('memory.scope.repository', { name: scope.repositoryKey });
        }
    };
    const scopes: MemoryScope[] = [
        { kind: 'workspace' },
        ...(projects.data?.projects ?? []).map(
            (project): MemoryScope => ({ kind: 'project', projectId: project.id }),
        ),
        ...(repositories.data?.repositories ?? []).map(
            (repository): MemoryScope => ({ kind: 'repository', repositoryKey: repository.key }),
        ),
    ];
    const options: MemoryScopeOption[] = scopes.map((scope) => ({
        value: memoryScopeKey(scope),
        scope,
        label: labelOf(scope),
    }));
    return {
        options,
        labelOf,
        /** The scope of an option's value; undefined for an unknown one. */
        scopeOf: (value: string): MemoryScope | undefined =>
            options.find((option) => option.value === value)?.scope,
        /** The project's name, for "Project memory · web-app". */
        projectName,
        ready: projects.data !== undefined && repositories.data !== undefined,
    };
}
