import { Badge } from '@landed/design-system';
import { TerminalSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** "All commands", in the warn tone: the agent may run any shell command on the worker. */
export function AllCommandsBadge() {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Badge
            variant="warn"
            icon={<TerminalSquare aria-hidden="true" />}
            title={t('agents.allCommandsTitle')}
        >
            {t('agents.allCommands')}
        </Badge>
    );
}
