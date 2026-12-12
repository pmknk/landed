import { PageIcon } from '@landed/contracts';
import { useTranslation } from 'react-i18next';
import { PAGE_ICON } from '../model/page-icon';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';

/** The page icons as a row of toggle buttons, one pressed. */
export function IconPicker({
    value,
    onChange,
    labelId,
}: {
    readonly value: PageIcon;
    readonly onChange: (icon: PageIcon) => void;
    readonly labelId: string;
}) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    return (
        <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
            {PageIcon.options.map((icon) => {
                const Icon = PAGE_ICON[icon];
                const pressed = icon === value;
                return (
                    <button
                        key={icon}
                        type="button"
                        aria-pressed={pressed}
                        aria-label={t(`icon.${icon}`)}
                        title={t(`icon.${icon}`)}
                        onClick={() => onChange(icon)}
                        className={`inline-flex size-8 items-center justify-center rounded-ctl border transition-colors focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent ${pressed ? 'border-primary bg-info-bg text-primary' : 'border-line text-text-2 hover:bg-muted-bg'}`}
                    >
                        <Icon aria-hidden="true" className="size-4" />
                    </button>
                );
            })}
        </div>
    );
}
