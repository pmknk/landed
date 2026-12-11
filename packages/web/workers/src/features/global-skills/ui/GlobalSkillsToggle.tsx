import { Role, type WorkerSummary } from '@landed/contracts';
import { Switch } from '@landed/design-system';
import { useCurrentSession } from '@landed/web-auth';
import { useShownWorkspace } from '@landed/web-onboarding';
import { useAnnounce } from '@landed/web-shell';
import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { useUpdateWorker } from '../api/update-worker.mutation';

export interface GlobalSkillsToggleProps {
    readonly workspaceId: string;
    readonly worker: WorkerSummary;
}

/**
 * "Show this machine's personal Claude skills in Landed": off by default. When on, the worker
 * indexes `~/.claude/skills` (names and file sizes only; contents are read when someone opens
 * a skill) and the Skills page lists them as Global skills, never used in runs. Only an Owner,
 * an Admin or the person who added the worker can change it; anyone else sees it read-only.
 */
export function GlobalSkillsToggle({ workspaceId, worker }: GlobalSkillsToggleProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const announce = useAnnounce();
    const descriptionId = useId();
    const { role } = useShownWorkspace();
    const { data: session } = useCurrentSession();
    const update = useUpdateWorker(workspaceId, worker.id);
    const allowed =
        role === Role.enum.Owner ||
        role === Role.enum.Admin ||
        (session !== undefined && worker.createdBy === session.user.id);
    return (
        <div className="flex basis-full flex-col gap-1 border-t border-line pt-2.5">
            <label className="flex cursor-pointer items-center gap-2.5 text-small font-medium has-disabled:cursor-default">
                <Switch
                    checked={worker.showGlobalSkills}
                    disabled={!allowed || update.isPending}
                    aria-describedby={descriptionId}
                    onChange={(event) =>
                        update.mutate(
                            { showGlobalSkills: event.target.checked },
                            {
                                onSuccess: (saved) =>
                                    announce(
                                        saved.showGlobalSkills
                                            ? t('globalSkills.on', { name: worker.name })
                                            : t('globalSkills.off', { name: worker.name }),
                                        { snackbar: 'ok' },
                                    ),
                                onError: () =>
                                    announce(t('globalSkills.failed'), { snackbar: 'err' }),
                            },
                        )
                    }
                />
                {t('globalSkills.label')}
            </label>
            <p id={descriptionId} className="ps-[2.625rem] text-small text-muted-foreground">
                <Trans
                    t={t}
                    i18nKey="globalSkills.text"
                    components={{
                        code: (
                            <code className="rounded-[5px] bg-code-bg px-1 font-mono text-[0.6875rem] text-code-text" />
                        ),
                    }}
                />
                {!allowed && ` ${t('globalSkills.notAllowed')}`}
            </p>
        </div>
    );
}
