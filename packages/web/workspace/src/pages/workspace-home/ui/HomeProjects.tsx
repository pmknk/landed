import { Link } from '@tanstack/react-router';
import { WorkspacePath } from '@landed/web-shell';
import { FolderGit2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKSPACE_NAMESPACE } from '../../../shared/i18n/workspace-messages';

/**
 * The home's "Projects" panel, empty until the workspace has projects: what a project is and
 * "Go to Projects".
 */
export function HomeProjects() {
    const { t } = useTranslation(WORKSPACE_NAMESPACE);
    const headingId = useId();
    return (
        <section
            aria-labelledby={headingId}
            className="flex min-w-0 flex-col overflow-hidden rounded-box border border-line bg-surface"
        >
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                <h2 id={headingId} className="text-h2">
                    {t('home.projects.heading')}
                </h2>
                <Link to={WorkspacePath.Projects} className="text-small">
                    {t('home.projects.all')}
                </Link>
            </div>
            <div className="flex items-start gap-3.5 px-4 py-4">
                <span
                    aria-hidden="true"
                    className="flex size-10 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-line-3 bg-background text-muted-foreground"
                >
                    <FolderGit2 className="size-4.5" strokeWidth={2} />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="font-semibold">{t('home.projects.empty')}</p>
                    <p className="text-small text-muted-foreground">{t('home.projects.text')}</p>
                </div>
            </div>
        </section>
    );
}
