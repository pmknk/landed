import { CLAUDE_MD } from '@landed/contracts';

/**
 * The name an agent or instruction file takes in Landed: an agent keeps its name; an
 * instruction becomes a rule name (`CLAUDE.md` becomes `claude`, `frontend/react` becomes
 * `frontend-react`, `e2e/CLAUDE.md` becomes `e2e-CLAUDE.md`).
 */
export function landedFileName(kind: 'agent' | 'instruction', name: string): string {
    if (kind === 'agent') return name;
    return name === CLAUDE_MD ? 'claude' : name.replace(/\//g, '-');
}

/**
 * What makes two files copies of the same item: their name as Landed would keep it, case
 * aside (`CLAUDE.md` in a repository and `claude` in Landed are the same instruction).
 */
export const duplicateNameOf = (kind: 'agent' | 'instruction', name: string): string =>
    landedFileName(kind, name).toLowerCase();
