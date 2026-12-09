import { ThemeToggle } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

/** The design system's theme toggle, its group and options named in the reader's language. */
export function TranslatedThemeToggle() {
    const { t } = useTranslation(COMMON_NAMESPACE);
    return (
        <ThemeToggle
            labels={{
                group: t('theme.group'),
                dark: t('theme.dark'),
                light: t('theme.light'),
                system: t('theme.system'),
            }}
        />
    );
}
