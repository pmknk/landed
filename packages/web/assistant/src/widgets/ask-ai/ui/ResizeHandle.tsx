import { ResizeHandle as PanelResizeHandle } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { clampSize, DOCK_SIZE, DOCK_STEP, type DockSide } from '../model/dock-state';

export interface ResizeHandleProps {
    readonly side: DockSide;
    readonly size: number;
    readonly onResize: (size: number) => void;
}

/**
 * The panel's inner edge (the design system's `ResizeHandle`): drag it, or focus it and use the
 * arrow keys (Home and End for the smallest and the largest size), to make the panel bigger or
 * smaller; a double click puts it back to its first size.
 */
export function ResizeHandle({ side, size, onResize }: ResizeHandleProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const bounds = DOCK_SIZE[side];
    return (
        <PanelResizeHandle
            edge={side === 'right' ? 'start' : 'top'}
            value={size}
            min={bounds.min}
            max={bounds.max}
            step={DOCK_STEP}
            onChange={(next) => onResize(clampSize(side, next))}
            onReset={() => onResize(clampSize(side, bounds.initial))}
            label={t('panel.resize')}
        />
    );
}
