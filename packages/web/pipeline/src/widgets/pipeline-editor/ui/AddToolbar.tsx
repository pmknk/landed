import { Layers } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NODE_LOOK, type NodeLook } from '../../../shared/config/node-look';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

/** What the Add toolbar can add. */
export type AddChoice =
    | 'agent'
    | 'writeTests'
    | 'runTests'
    | 'person'
    | 'script'
    | 'http'
    | 'mcp'
    | 'condition'
    | 'push'
    | 'wait'
    | 'subpipeline'
    | 'done'
    | 'output'
    | 'fromBlocks';

const PIPELINE_ENTRIES: readonly { readonly look: NodeLook; readonly choice: AddChoice }[] = [
    { look: 'agent', choice: 'agent' },
    { look: 'writeTests', choice: 'writeTests' },
    { look: 'runTests', choice: 'runTests' },
    { look: 'person', choice: 'person' },
    { look: 'script', choice: 'script' },
    { look: 'http', choice: 'http' },
    { look: 'tool', choice: 'mcp' },
    { look: 'condition', choice: 'condition' },
    { look: 'push', choice: 'push' },
    { look: 'wait', choice: 'wait' },
    { look: 'subPipeline', choice: 'subpipeline' },
    { look: 'done', choice: 'done' },
];

/** A flow's map: it ends at an Output node instead of Done. */
const SUB_PIPELINE_ENTRIES: readonly { readonly look: NodeLook; readonly choice: AddChoice }[] = [
    { look: 'agent', choice: 'agent' },
    { look: 'person', choice: 'person' },
    { look: 'script', choice: 'script' },
    { look: 'http', choice: 'http' },
    { look: 'tool', choice: 'mcp' },
    { look: 'condition', choice: 'condition' },
    { look: 'subPipeline', choice: 'subpipeline' },
    { look: 'output', choice: 'output' },
];

const CHIP =
    'inline-flex h-6.5 items-center gap-1.5 rounded-[7px] border border-line bg-background ps-0.5 pe-2 text-[0.75rem] font-medium whitespace-nowrap transition-colors hover:bg-surface focus-visible:shadow-focus focus-visible:outline-none';

/**
 * "Add": Agent, the test presets (Write tests, Run tests: agent blocks with a tests permission), Person, Script, API, Tool, Condition, Push & PR, Wait, Flow and Done; then "From Blocks", and
 * `end` at the far end (a project's map: "Start from a template"). On a flow's map, Output
 * takes Done's place, and Push & PR and Wait are not offered (a flow runs as a tool too).
 */
export function AddToolbar({
    onAdd,
    subPipeline = false,
    end,
}: {
    readonly onAdd: (choice: AddChoice) => void;
    readonly subPipeline?: boolean;
    readonly end?: ReactNode;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const entries = subPipeline ? SUB_PIPELINE_ENTRIES : PIPELINE_ENTRIES;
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
            {entries.map(({ look, choice }) => {
                const { icon: Icon, tile } = NODE_LOOK[look];
                const label = t(`toolbar.${look}`);
                return (
                    <button
                        key={look}
                        type="button"
                        aria-label={t('toolbar.addNamed', { name: label })}
                        className={CHIP}
                        onClick={() => onAdd(choice)}
                    >
                        <span
                            aria-hidden="true"
                            className={`inline-flex size-5 flex-none items-center justify-center rounded-[6px] ${tile}`}
                        >
                            <Icon className="size-3" strokeWidth={2} />
                        </span>
                        {label}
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
            {end !== undefined && end !== null && <div className="ms-auto">{end}</div>}
        </div>
    );
}
