import { Tooltip, TooltipContent, TooltipTrigger } from '@landed/design-system';
import { Layers } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { NODE_LOOK, type NodeLook } from '../../../shared/config/node-look';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

/** What the Add toolbar can add. */
export type AddChoice =
    | 'agent'
    | 'person'
    | 'script'
    | 'http'
    | 'condition'
    | 'done'
    | 'fromBlocks';

const ENTRIES: readonly { readonly look: NodeLook; readonly choice: AddChoice | null }[] = [
    { look: 'agent', choice: 'agent' },
    { look: 'person', choice: 'person' },
    { look: 'script', choice: 'script' },
    { look: 'http', choice: 'http' },
    { look: 'tool', choice: null },
    { look: 'condition', choice: 'condition' },
    { look: 'subPipeline', choice: null },
    { look: 'done', choice: 'done' },
];

const CHIP =
    'inline-flex h-6.5 items-center gap-1.5 rounded-[7px] border border-line bg-background ps-0.5 pe-2 text-[0.75rem] font-medium whitespace-nowrap transition-colors hover:bg-surface focus-visible:shadow-focus focus-visible:outline-none';

/**
 * "Add": Agent, Person, Script, API, Tool, Condition, Sub-pipeline and Done; then "From
 * Blocks". Tool and Sub-pipeline come later: they stay disabled with "Soon" (on hover and on
 * focus, since they keep their place in the tab order).
 */
export function AddToolbar({ onAdd }: { readonly onAdd: (choice: AddChoice) => void }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const soonId = useId();
    return (
        <div
            role="toolbar"
            aria-label={t('toolbar.label')}
            className="flex flex-wrap items-center gap-1.5 border-b border-line px-2.5 py-2"
        >
            <span
                aria-hidden="true"
                className="px-1 text-[0.75rem] font-semibold text-muted-foreground"
            >
                {t('toolbar.add')}
            </span>
            <span id={soonId} className="sr-only">
                {t('toolbar.soon')}
            </span>
            {ENTRIES.map(({ look, choice }) => {
                const { icon: Icon, tile } = NODE_LOOK[look];
                const label = t(`toolbar.${look}`);
                const content = (
                    <>
                        <span
                            aria-hidden="true"
                            className={`inline-flex size-5 flex-none items-center justify-center rounded-[6px] ${tile}`}
                        >
                            <Icon className="size-3" strokeWidth={2} />
                        </span>
                        {label}
                    </>
                );
                if (choice === null) {
                    return (
                        <Tooltip key={look}>
                            <TooltipTrigger asChild>
                                <button
                                    type="button"
                                    aria-disabled="true"
                                    aria-describedby={soonId}
                                    aria-label={t('toolbar.addNamed', { name: label })}
                                    className={`${CHIP} cursor-not-allowed opacity-55 hover:bg-background`}
                                >
                                    {content}
                                </button>
                            </TooltipTrigger>
                            <TooltipContent>{t('toolbar.soon')}</TooltipContent>
                        </Tooltip>
                    );
                }
                return (
                    <button
                        key={look}
                        type="button"
                        aria-label={t('toolbar.addNamed', { name: label })}
                        className={CHIP}
                        onClick={() => onAdd(choice)}
                    >
                        {content}
                    </button>
                );
            })}
            <span aria-hidden="true" className="mx-1 h-4.5 w-px bg-line" />
            <button
                type="button"
                className="inline-flex h-6.5 items-center gap-1 rounded-[7px] px-2 text-[0.75rem] font-medium text-info-text hover:bg-surface focus-visible:shadow-focus focus-visible:outline-none"
                onClick={() => onAdd('fromBlocks')}
            >
                <Layers aria-hidden="true" className="size-3.5" strokeWidth={2} />
                {t('toolbar.fromBlocks')}
            </button>
        </div>
    );
}
