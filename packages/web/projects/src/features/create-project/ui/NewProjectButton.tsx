import { useNavigate } from '@tanstack/react-router';
import { Button } from '@landed/design-system';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ProjectSection, projectPagePath } from '../../../shared/config/project-paths';
import { PROJECTS_NAMESPACE } from '../../../shared/i18n/projects-messages';
import { NewProjectDialog } from './NewProjectDialog';

/** How the button looks: the page's primary button, the navigation's +, or a dashed card. */
export const NewProjectButtonLook = { Button: 'button', Icon: 'icon', Card: 'card' } as const;
export type NewProjectButtonLook = (typeof NewProjectButtonLook)[keyof typeof NewProjectButtonLook];

export interface NewProjectButtonProps {
    readonly workspaceId: string;
    readonly look?: NewProjectButtonLook;
    /** Disables it, e.g. for a Member; the reason's id describes it. */
    readonly disabledReasonId?: string;
}

/** "New project" and its dialog; a created project opens. */
export function NewProjectButton({
    workspaceId,
    look = NewProjectButtonLook.Button,
    disabledReasonId,
}: NewProjectButtonProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const disabled = disabledReasonId !== undefined;

    let trigger;
    if (look === NewProjectButtonLook.Icon) {
        trigger = (
            <button
                type="button"
                aria-label={t('nav.new')}
                onClick={() => setOpen(true)}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-ctl text-muted-foreground transition-colors hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <Plus aria-hidden="true" className="size-4" strokeWidth={2} />
            </button>
        );
    } else if (look === NewProjectButtonLook.Card) {
        trigger = (
            <button
                type="button"
                disabled={disabled}
                aria-describedby={disabledReasonId}
                onClick={() => setOpen(true)}
                className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-box border border-dashed border-line-3 text-text-2 transition-colors hover:border-line-3 hover:bg-surface hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent disabled:pointer-events-none disabled:opacity-50"
            >
                <span
                    aria-hidden="true"
                    className="inline-flex size-10 items-center justify-center rounded-[10px] bg-muted-bg"
                >
                    <Plus className="size-4.5" strokeWidth={2} />
                </span>
                {t('projects.new')}
            </button>
        );
    } else {
        trigger = (
            <Button
                type="button"
                disabled={disabled}
                aria-describedby={disabledReasonId}
                onClick={() => setOpen(true)}
            >
                <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                {t('projects.new')}
            </Button>
        );
    }

    return (
        <>
            {trigger}
            {!disabled && (
                <NewProjectDialog
                    workspaceId={workspaceId}
                    open={open}
                    onOpenChange={setOpen}
                    onCreated={(project) =>
                        void navigate({ to: projectPagePath(project.id, ProjectSection.Tickets) })
                    }
                />
            )}
        </>
    );
}
