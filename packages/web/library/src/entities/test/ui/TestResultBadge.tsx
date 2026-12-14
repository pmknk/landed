import type { TestResultStatus } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** The badge colour of each result. */
export const RESULT_VARIANT = {
    passed: 'ok',
    failed: 'err',
    blocked: 'warn',
    skipped: 'neutral',
    not_confirmed: 'mod',
} as const satisfies Record<TestResultStatus, string>;

/** The dot colour of each result in a strip. */
export const RESULT_DOT: Record<TestResultStatus, string> = {
    passed: 'bg-ok',
    failed: 'bg-err',
    blocked: 'bg-warn',
    skipped: 'bg-line-3',
    not_confirmed: 'bg-mod',
};

export interface TestResultBadgeProps {
    readonly status: TestResultStatus;
    /** Shown before the status, e.g. the environment. */
    readonly prefix?: string;
}

/** A result's status on a pill, in words ("Passed", "Failed"…), the colour repeating it. */
export function TestResultBadge({ status, prefix }: TestResultBadgeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Badge variant={RESULT_VARIANT[status]} dot>
            {prefix ? `${prefix} · ` : ''}
            {t(`tests.status.${status}`)}
        </Badge>
    );
}
