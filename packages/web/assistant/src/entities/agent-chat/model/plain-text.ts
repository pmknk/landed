/** Markdown as one plain line, for a list's preview: no emphasis marks, headings, code ticks or table rules. */
export function plainText(markdown: string): string {
    return markdown
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
        .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, ' ')
        .replace(/\*\*|__|~~|[*`]/g, '')
        .replace(/\|/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}
