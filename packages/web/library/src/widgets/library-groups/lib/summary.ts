import { splitFrontmatter } from '@landed/design-system';

/**
 * One line that says what a Markdown file is about: its frontmatter's `description`, else its
 * first line of prose (list markers, emphasis and code ticks dropped), else its first heading.
 */
export function summaryOf(text: string): string {
    const front = splitFrontmatter(text);
    const described = front?.fields.find(([key]) => key.toLowerCase() === 'description')?.[1];
    if (described) return described.trim();
    const lines = (front?.body ?? text)
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '' && !/^(```|---|<!--|\|)/.test(line));
    const clean = (line: string) =>
        line
            .replace(/^#+\s*/, '')
            .replace(/^([-*+]|\d+\.)\s+/, '')
            .replace(/[*_`]/g, '')
            .trim();
    const prose = lines.find((line) => !line.startsWith('#'));
    return clean(prose ?? lines[0] ?? '');
}
