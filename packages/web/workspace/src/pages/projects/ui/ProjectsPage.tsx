import { Link } from '@tanstack/react-router';
import { Button } from '@landed/design-system';
import { useDocumentTitle, WorkspacePath } from '@landed/web-shell';
import { Plus } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKSPACE_NAMESPACE } from '../../../shared/i18n/workspace-messages';
import { ProjectsDrawing } from '../../../shared/ui/ProjectsDrawing';

/**
 * `/projects`, for now only its empty state: the `h1` "Projects", "Add project" disabled with
 * why before it (and as its description), then a dashed panel with drawn repository cards, "No
 * projects yet", what a project is and how one is added, and "Go to Workers", where that
 * starts. Titled "Projects – Landed".
 */
export function ProjectsPage() {
    const { t } = useTranslation(WORKSPACE_NAMESPACE);
    const reasonId = useId();
    useDocumentTitle(t('projects.title'));

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('projects.heading')}</h1>
                    <p className="text-muted-foreground">{t('projects.subline')}</p>
                </div>
                <div className="flex items-center gap-3">
                    <p id={reasonId} className="text-small text-muted-foreground">
                        {t('projects.addUnavailable')}
                    </p>
                    <Button type="button" disabled aria-describedby={reasonId}>
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('projects.add')}
                    </Button>
                </div>
            </div>
            <section className="flex flex-col items-center gap-3.5 rounded-panel border border-dashed border-line-3 px-6 py-16 text-center">
                <ProjectsDrawing />
                <h2 className="mt-2 text-h2">{t('projects.empty.heading')}</h2>
                <p className="max-w-110 text-muted-foreground">{t('projects.empty.text')}</p>
                <Button asChild size="lg" variant="secondary" className="font-medium">
                    <Link to={WorkspacePath.Workers}>
                        {t('projects.empty.workers')}
                        <span aria-hidden="true" className="arr">
                            →
                        </span>
                    </Link>
                </Button>
            </section>
        </div>
    );
}
