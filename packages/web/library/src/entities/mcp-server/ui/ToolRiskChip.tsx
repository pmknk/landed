import { Badge } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { ToolRisk } from '../lib/tool-risk';

export interface ToolRiskChipProps {
    readonly risk: ToolRisk;
}

/** "Read-only", "Destructive" or "May change data": what a tool says it does, as a chip. */
export function ToolRiskChip({ risk }: ToolRiskChipProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const variant = risk === 'readOnly' ? 'ok' : risk === 'destructive' ? 'err' : 'warn';
    return <Badge variant={variant}>{t(`mcpServer.risk.${risk}`)}</Badge>;
}
