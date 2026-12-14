import type { Agent } from '@landed/contracts';
import { slugOf } from '../../../shared/lib/slug';

/** The agent file's name for a Landed agent: its name as a slug (`Code reviewer` → `code-reviewer`). */
export const agentFileNameOf = (agent: Pick<Agent, 'name'>): string =>
    slugOf(agent.name) || 'agent';
