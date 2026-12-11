/** A worker's path with its home folder shown as `~` (`~/.landed/tickets/WEB-12/web-app`). */
export function displayPath(path: string, home: string): string {
    if (home === '' || home === '/') return path;
    if (path === home) return '~';
    for (const separator of ['/', '\\']) {
        if (path.startsWith(`${home}${separator}`)) return `~${path.slice(home.length)}`;
    }
    return path;
}
