import type { StarterPipeline } from '@landed/contracts';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@landed/design-system';
import { ChevronDown, GitBranch, GitPullRequest, LayoutTemplate, Workflow } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

const TEMPLATES = [
    { value: 'simple', icon: Workflow },
    { value: 'triage', icon: GitBranch },
    { value: 'codeCi', icon: GitPullRequest },
] as const satisfies readonly { readonly value: StarterPipeline; readonly icon: unknown }[];

export interface TemplateMenuProps {
    /** Whether the map has changes a template would replace: it asks first. */
    readonly dirty: boolean;
    readonly onPick: (template: StarterPipeline) => void;
}

/**
 * "Start from a template", at the end of the Add toolbar: Simple (Write spec → Write code →
 * Review → Done), Triage and flows, or Code + CI (Write code → Push & PR → Wait for CI →
 * Review, with Fix CI looping back to Push & PR). Picking one replaces the map, unsaved until the person
 * saves; a map with unsaved changes asks first.
 */
export function TemplateMenu({ dirty, onPick }: TemplateMenuProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const [asking, setAsking] = useState<StarterPipeline | null>(null);
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger className="inline-flex h-6.5 items-center gap-1 rounded-[7px] px-2 text-[0.75rem] font-medium text-text-2 hover:bg-surface focus-visible:shadow-focus focus-visible:outline-none">
                    <LayoutTemplate aria-hidden="true" className="size-3.5" strokeWidth={2} />
                    {t('toolbar.templates')}
                    <ChevronDown aria-hidden="true" className="size-3" strokeWidth={2} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72">
                    {TEMPLATES.map(({ value, icon: Icon }) => (
                        <DropdownMenuItem
                            key={value}
                            className="items-start gap-2.5 py-2"
                            onSelect={() => (dirty ? setAsking(value) : onPick(value))}
                        >
                            <Icon
                                aria-hidden="true"
                                className="mt-0.5 size-4 flex-none text-muted-foreground"
                                strokeWidth={1.8}
                            />
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="font-semibold">{t(`starter.${value}`)}</span>
                                <span className="text-small whitespace-normal text-muted-foreground">
                                    {t(`starter.${value}Text`)}
                                </span>
                            </span>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t('starter.replaceTitle', {
                                name: asking === null ? '' : t(`starter.${asking}`),
                            })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>{t('starter.replaceText')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('starter.keep')}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                if (asking !== null) onPick(asking);
                                setAsking(null);
                            }}
                        >
                            {t('starter.replace')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
