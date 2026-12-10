/** What a file of a skill folder is, as the file lists say it. */
export const SkillFileKind = {
    Instructions: 'instructions',
    Reference: 'reference',
    Script: 'script',
} as const;
export type SkillFileKind = (typeof SkillFileKind)[keyof typeof SkillFileKind];

const SCRIPT_EXTENSION = /\.(sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl)$/i;

/** Whether the file is a script the agent may run: under `scripts/` or a script's extension. */
export const isScript = (path: string): boolean =>
    path.startsWith('scripts/') || SCRIPT_EXTENSION.test(path);

/** A file's kind by its path: SKILL.md holds the instructions, scripts run, the rest is read. */
export function skillFileKind(path: string): SkillFileKind {
    if (path === 'SKILL.md') return SkillFileKind.Instructions;
    return isScript(path) ? SkillFileKind.Script : SkillFileKind.Reference;
}
