import type { MemoryStatus } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

const VARIANT = { approved: 'ok', draft: 'warn', outdated: 'neutral' } as const;

export interface MemoryStatusBadgeProps {
    readonly status: MemoryStatus;
}

/** Approved (green), Draft (amber) or Outdated (grey, struck through). */
export function MemoryStatusBadge({ status }: MemoryStatusBadgeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Badge
            variant={VARIANT[status]}
            className={status === 'outdated' ? 'line-through' : undefined}
        >
            {t(`memory.status.${status}`)}
        </Badge>
    );
}
