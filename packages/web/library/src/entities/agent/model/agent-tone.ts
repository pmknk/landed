import type { AgentTemplate } from '@landed/contracts';

/** The tile colours of each Landed agent's icon; an agent made from blank is neutral. */
const TEMPLATE_TONE: Record<AgentTemplate, string> = {
    'spec-writer': 'bg-info-bg text-info-text',
    coder: 'bg-ok-bg text-ok-text',
    reviewer: 'bg-warn-bg text-warn-text',
    'test-writer': 'bg-err-bg text-err-text',
};

/** The tile colours of an agent's icon, by the Landed agent it was copied from. */
export const agentTone = (template: AgentTemplate | null): string =>
    template === null ? 'bg-muted-bg text-text-2' : TEMPLATE_TONE[template];
