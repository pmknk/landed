import type { UsageSeries, UsageSplit } from '@landed/contracts';
import type { TFunction } from 'i18next';
import { modelLabel } from '../../../shared/lib/format';

/** A series' name as the legend, the tooltip and the table say it. */
export function seriesLabel(t: TFunction, split: UsageSplit, series: UsageSeries): string {
    if (split === 'model') return modelLabel(series.key) ?? t('model.unknown');
    if (split === 'kind') return t(`kind.${series.key}`);
    return series.key === 'other' ? t('project.other') : series.label;
}
