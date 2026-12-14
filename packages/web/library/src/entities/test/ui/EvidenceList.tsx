import type { TestEvidence } from '@landed/contracts';
import { Check, Globe, Image as ImageIcon, Link2, Code2, Type, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { testImageUrl } from '../api/test.queries';

const TYPE_ICON = {
    text: Type,
    url: Link2,
    network: Globe,
    dom: Code2,
    screenshot: ImageIcon,
} as const;

export interface EvidenceListProps {
    readonly workspaceId: string;
    readonly evidence: readonly TestEvidence[];
}

/**
 * A result's evidence: one line per check — held or not (an icon and words), its kind, what
 * was seen — and its screenshot as a thumbnail that opens full size in a new tab.
 */
export function EvidenceList({ workspaceId, evidence }: EvidenceListProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (evidence.length === 0) {
        return <p className="text-small text-muted-foreground">{t('tests.noEvidence')}</p>;
    }
    return (
        <ul className="flex flex-col gap-1.5">
            {evidence.map((item, index) => {
                const Icon = TYPE_ICON[item.type];
                return (
                    <li
                        key={`${item.check}-${index}`}
                        className="flex items-start gap-2.5 text-small"
                    >
                        <span className="mt-0.5 flex-none">
                            {item.passed === false ? (
                                <X aria-hidden="true" className="size-3.5 text-err-text" />
                            ) : item.passed === true ? (
                                <Check aria-hidden="true" className="size-3.5 text-ok-text" />
                            ) : (
                                <span aria-hidden="true" className="block size-3.5" />
                            )}
                            <span className="sr-only">
                                {item.passed === false
                                    ? t('tests.evidence.failed')
                                    : item.passed === true
                                      ? t('tests.evidence.held')
                                      : ''}
                            </span>
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                                {item.check && (
                                    <span className="font-mono text-mono-sm font-semibold">
                                        {item.check}
                                    </span>
                                )}
                                <span className="inline-flex items-center gap-1 rounded-[5px] bg-muted-bg px-1.5 text-caption text-text-2">
                                    <Icon aria-hidden="true" className="size-3" />
                                    {t(`tests.evidence.type.${item.type}`)}
                                </span>
                                <span className="text-text-2 [overflow-wrap:anywhere]">
                                    {item.detail}
                                </span>
                            </span>
                            {item.imageId !== null && (
                                <a
                                    href={testImageUrl(workspaceId, item.imageId)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="w-fit rounded-box border border-line focus-visible:shadow-focus focus-visible:outline-none"
                                >
                                    <img
                                        src={testImageUrl(workspaceId, item.imageId)}
                                        alt={t('tests.evidence.screenshot', {
                                            check: item.check || t('tests.evidence.thisCheck'),
                                        })}
                                        loading="lazy"
                                        className="h-24 max-w-56 rounded-box object-cover object-top"
                                    />
                                </a>
                            )}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}
