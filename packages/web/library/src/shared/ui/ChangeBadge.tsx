import type { ItemChange } from '@landed/contracts';
import { Badge } from '@landed/design-system';
import { GitPullRequest } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';

export interface ChangeBadgeProps {
    readonly change: ItemChange;
}

/**
 * An item's change waiting in its pull request: "Pending in PR #12", "Removal pending in PR
 * #12", or "Pending on landed/skill-review" when the branch was pushed without one.
 */
export function ChangeBadge({ change }: ChangeBadgeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const number = change.pr?.number;
    const text =
        number == null
            ? t('change.pendingBranch', { branch: change.branch })
            : change.op === 'remove'
              ? t('change.removalPending', { number })
              : t('change.pending', { number });
    return (
        <Badge variant="warn" icon={<GitPullRequest />}>
            {text}
        </Badge>
    );
}
