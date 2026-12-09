import { useTranslation } from 'react-i18next';
import { LEGAL_LINKS } from '../config/legal-links';
import { COMMON_NAMESPACE } from '../i18n/common-messages';

/** The legal pages in the drawn order. */
const LINK_ORDER = ['terms', 'privacy', 'security'] as const satisfies ReadonlyArray<
    keyof typeof LEGAL_LINKS
>;

export interface LegalLinksProps {
    readonly className?: string;
}

/**
 * Terms, Privacy and Security at their fixed URLs, as a list of links, each
 * at least 24px tall so small text keeps a WCAG 2.5.8 target (ADR 0019).
 */
export function LegalLinks({ className }: LegalLinksProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    return (
        <ul className={className}>
            {LINK_ORDER.map((page) => (
                <li key={page}>
                    <a href={LEGAL_LINKS[page]} className="inline-flex min-h-6 items-center">
                        {t(`footer.${page}`)}
                    </a>
                </li>
            ))}
        </ul>
    );
}
