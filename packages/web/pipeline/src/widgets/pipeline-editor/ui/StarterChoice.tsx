import type { StarterPipeline } from '@landed/contracts';
import { GitBranch, Workflow } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

const STARTERS = [
    { value: 'simple', icon: Workflow },
    { value: 'triage', icon: GitBranch },
] as const satisfies readonly { readonly value: StarterPipeline; readonly icon: unknown }[];

export interface StarterChoiceProps {
    readonly value: StarterPipeline;
    readonly onChange: (value: StarterPipeline) => void;
}

/**
 * "Pick a map to start from", for a project with nothing saved: Simple (Write spec → Write
 * code → Review → Done) or Triage and flows. Either stays unsaved until the person saves.
 */
export function StarterChoice({ value, onChange }: StarterChoiceProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const name = useId();
    const titleId = useId();
    return (
        <fieldset
            aria-labelledby={titleId}
            className="flex flex-col gap-2 rounded-box border border-line bg-surface p-3"
        >
            <legend className="sr-only">{t('starter.label')}</legend>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span id={titleId} className="font-semibold">
                    {t('starter.title')}
                </span>
                <span className="text-small text-muted-foreground">{t('starter.text')}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
                {STARTERS.map(({ value: option, icon: Icon }) => {
                    const checked = option === value;
                    return (
                        <label
                            key={option}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-box border bg-background p-3 has-[:focus-visible]:shadow-focus ${
                                checked
                                    ? 'border-primary shadow-[0_0_0_3px_color-mix(in_oklab,var(--primary)_14%,transparent)]'
                                    : 'border-line hover:border-line-3'
                            }`}
                        >
                            <input
                                type="radio"
                                name={name}
                                value={option}
                                checked={checked}
                                onChange={() => onChange(option)}
                                className="mt-1 size-3.5 flex-none accent-[var(--primary)]"
                            />
                            <Icon
                                aria-hidden="true"
                                className="mt-0.5 size-4 flex-none text-muted-foreground"
                                strokeWidth={1.8}
                            />
                            <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="font-semibold">{t(`starter.${option}`)}</span>
                                <span className="text-small text-muted-foreground">
                                    {t(`starter.${option}Text`)}
                                </span>
                            </span>
                        </label>
                    );
                })}
            </div>
        </fieldset>
    );
}
