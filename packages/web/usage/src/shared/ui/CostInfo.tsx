import { Popover, PopoverContent, PopoverTrigger } from '@landed/design-system';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { USAGE_NAMESPACE } from '../i18n/usage-messages';

export interface CostInfoProps {
    /** The date of the price table (`YYYY-MM-DD`). */
    readonly pricesAsOf: string;
}

/** An "i" button beside a cost: a popover on how the API-equivalent cost is worked out. */
export function CostInfo({ pricesAsOf }: CostInfoProps) {
    const { t } = useTranslation(USAGE_NAMESPACE);
    return (
        <Popover>
            <PopoverTrigger
                aria-label={t('cost.about')}
                className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted-bg hover:text-foreground focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
            >
                <Info aria-hidden="true" className="size-3.5" />
            </PopoverTrigger>
            <PopoverContent align="start" aria-label={t('cost.aboutTitle')}>
                <p className="m-0 font-semibold">{t('cost.aboutTitle')}</p>
                <p className="mt-1.5 mb-0 text-small text-text-2">
                    {t('cost.how', { date: pricesAsOf })}
                </p>
                <p className="mt-1.5 mb-0 text-small text-text-2">{t('cost.subscription')}</p>
                <p className="mt-1.5 mb-0 text-small text-text-2">{t('cost.partial')}</p>
                <p className="mt-1.5 mb-0 text-small text-text-2">{t('cost.claudeCode')}</p>
            </PopoverContent>
        </Popover>
    );
}
