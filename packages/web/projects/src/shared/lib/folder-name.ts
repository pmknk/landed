/** The folder's last part, as a name to start from: `/srv/code/web-app` → `web-app`. */
export function folderName(folder: string): string {
    const parts = folder
        .trim()
        .split(/[\\/]+/)
        .filter(Boolean);
    const last = parts[parts.length - 1] ?? '';
    return /^[A-Za-z]:$/.test(last) ? '' : last;
}
