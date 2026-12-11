import type { PipelineColor } from '@landed/contracts';

/** How a pipeline's icon looks in each of its colours. */
export const PIPELINE_COLOR_TONE: Record<PipelineColor, string> = {
    gray: 'border-line-2 bg-muted-bg text-text-2',
    blue: 'border-info-line bg-info-bg text-info-text',
    green: 'border-ok-line bg-ok-bg text-ok-text',
    amber: 'border-warn-line bg-warn-bg text-warn-text',
    red: 'border-err-line bg-err-bg text-err-text',
    violet: 'border-transparent bg-mod-bg text-mod-text',
};

const SIZE_CLASS = {
    sm: 'size-5 rounded-[5px] text-[11px]',
    md: 'size-8 rounded-[8px] text-[0.9375rem]',
    lg: 'size-10 rounded-[10px] text-[1.0625rem]',
} as const;

export interface PipelineIconProps {
    readonly pipeline: { readonly name: string; readonly color: PipelineColor };
    readonly size?: keyof typeof SIZE_CLASS;
}

/** The pipeline's initial on a tile in its colour. Decorative: its name is always beside it. */
export function PipelineIcon({ pipeline, size = 'md' }: PipelineIconProps) {
    const initial = Array.from(pipeline.name.trim())[0]?.toUpperCase() ?? '?';
    return (
        <span
            aria-hidden="true"
            className={`inline-flex shrink-0 items-center justify-center border font-mono leading-none font-bold ${
                SIZE_CLASS[size]
            } ${PIPELINE_COLOR_TONE[pipeline.color]}`}
        >
            {initial}
        </span>
    );
}
