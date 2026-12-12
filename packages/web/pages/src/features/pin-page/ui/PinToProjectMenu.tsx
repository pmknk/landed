import { useQuery } from '@tanstack/react-query';
import type { PageSummary } from '@landed/contracts';
import { Button, Input, Popover, PopoverContent, PopoverTrigger } from '@landed/design-system';
import { ProjectTile, projectQueries } from '@landed/web-projects';
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { ChevronDown, Pin } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { navIconOf } from '../../../entities/page';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';
import { useUpdatePlacements } from '../api/update-placements.mutation';

/**
 * "Pin to project": a popover with each project (checked where the page shows) and the page's
 * label in the navigation. Each change is saved at once.
 */
export function PinToProjectMenu({
    workspaceId,
    page,
}: {
    readonly workspaceId: string;
    readonly page: PageSummary;
}) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const projects = useQuery(projectQueries.list(api, workspaceId)).data?.projects ?? [];
    const update = useUpdatePlacements(workspaceId, page.id);
    const [label, setLabel] = useState(page.placements.navLabel ?? '');
    const labelId = useId();
    const Icon = navIconOf(page);
    const save = (patch: Partial<PageSummary['placements']>) =>
        update.mutate(
            { ...page.placements, ...patch },
            { onError: () => announce(t('pin.failed')) },
        );
    const pinned = new Set(page.placements.projectIds);
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm">
                    <Pin aria-hidden="true" />
                    {t('pin.toProject')}
                    <ChevronDown aria-hidden="true" />
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-0">
                <p className="px-3 pt-3 pb-1.5 text-small text-muted-foreground">
                    {t('pin.projectHint')}
                </p>
                <ul className="grid gap-0.5 px-1.5">
                    {projects.map((project) => {
                        const checked = pinned.has(project.id);
                        return (
                            <li key={project.id}>
                                <label className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-ctl px-2 hover:bg-muted-bg">
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        disabled={update.isPending}
                                        onChange={() =>
                                            save({
                                                projectIds: checked
                                                    ? page.placements.projectIds.filter(
                                                          (id) => id !== project.id,
                                                      )
                                                    : [...page.placements.projectIds, project.id],
                                            })
                                        }
                                        className="size-4 accent-primary"
                                    />
                                    <ProjectTile project={project} size="sm" />
                                    <span className="min-w-0 flex-1 truncate">{project.name}</span>
                                    {checked && (
                                        <span className="text-caption text-muted-foreground">
                                            {t('pin.pinned')}
                                        </span>
                                    )}
                                </label>
                            </li>
                        );
                    })}
                </ul>
                <div className="mt-2 grid gap-1.5 border-t border-line p-3">
                    <label htmlFor={labelId} className="text-small font-medium">
                        {t('pin.navLabel')}
                    </label>
                    <div className="relative">
                        <Icon
                            aria-hidden="true"
                            className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-primary"
                        />
                        <Input
                            id={labelId}
                            value={label}
                            placeholder={page.title}
                            maxLength={60}
                            onChange={(event) => setLabel(event.target.value)}
                            onBlur={() => {
                                if (label !== (page.placements.navLabel ?? '')) {
                                    save({ navLabel: label.trim() || null });
                                }
                            }}
                            className="ps-8"
                        />
                    </div>
                </div>
            </PopoverContent>
        </Popover>
    );
}
