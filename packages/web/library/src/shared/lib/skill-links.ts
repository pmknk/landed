// The links check of a skill's SKILL.md: relative links and file paths it names that the skill
// folder does not have. Claude reads such files on demand, so a missing one fails quietly.

/** A Markdown link or image target: `[text](target)` or `![alt](target "title")`. */
const LINK = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
/** An inline code span that looks like a relative file path: `scripts/check.sh`. */
const CODE_PATH = /`((?:\.\/)?[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+\.[A-Za-z0-9]+)`/g;

/** A target that is not a path inside the skill: a URL, an anchor, an absolute path. */
const isExternal = (target: string): boolean =>
    /^[a-z][a-z0-9+.-]*:/i.test(target) ||
    target.startsWith('#') ||
    target.startsWith('/') ||
    target.startsWith('~');

/** A relative target as a path from the skill folder; null when it leaves the folder. */
function normalised(target: string): string | null {
    const clean = decodeURI(target.split('#')[0]?.split('?')[0] ?? '');
    const parts: string[] = [];
    for (const part of clean.split('/')) {
        if (part === '' || part === '.') continue;
        if (part === '..') {
            if (parts.length === 0) return null;
            parts.pop();
        } else parts.push(part);
    }
    return parts.length === 0 ? null : parts.join('/');
}

/**
 * The relative paths SKILL.md's body links to or names in code that are not a file or folder
 * of the skill, each once, in the order they appear.
 */
export function missingSkillLinks(body: string, paths: readonly string[]): string[] {
    const files = new Set(paths);
    const folders = new Set(
        paths.flatMap((path) =>
            path
                .split('/')
                .slice(0, -1)
                .map((_, at, parts) => parts.slice(0, at + 1).join('/')),
        ),
    );
    const missing: string[] = [];
    const check = (target: string) => {
        if (isExternal(target)) return;
        let path: string | null;
        try {
            path = normalised(target);
        } catch {
            path = target;
        }
        if (path === null || files.has(path) || folders.has(path.replace(/\/$/, ''))) return;
        if (!missing.includes(target)) missing.push(target);
    };
    for (const match of body.matchAll(LINK)) if (match[1]) check(match[1]);
    for (const match of body.matchAll(CODE_PATH)) if (match[1]) check(match[1]);
    return missing;
}
