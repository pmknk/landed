// @landed/web-projects: what the app's routes may import from the projects package — the
// Projects page and a project's page, the Repositories page and a repository's page, the "Your
// projects" navigation section and the home's Projects panel (ADR 0017), the project and
// repository entities, and the package's messages.
export { ProjectPage, type ProjectPageProps } from './pages/project';
export { ProjectsPage, type ProjectsPageProps } from './pages/projects';
export { RepositoriesPage, type RepositoriesPageProps } from './pages/repositories';
export { RepositoryPage, type RepositoryPageProps } from './pages/repository';
export { HomeProjects, type HomeProjectsProps } from './widgets/home-projects';
export { useProjectNavigation } from './widgets/project-navigation';
export {
    ProjectTile,
    TICKET_TYPE_TONE,
    projectQueries,
    ticketTypeTone,
    type ProjectTileProps,
} from './entities/project';
export {
    RepoChips,
    RepositoryPicker,
    repositoriesOf,
    repositoryQueries,
    type RepoChip,
    type RepoChipsProps,
    type RepositoryPickerProps,
} from './entities/repository';
export { ProjectSection } from './shared/config/project-paths';
export { PROJECTS_NAMESPACE, projectsMessages } from './shared/i18n/projects-messages';
