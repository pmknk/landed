import { apiUrl } from '@landed/web-shell';

/** Where the worker's code lives until the `landed` npm package exists. */
const LANDED_REPOSITORY = 'https://github.com/pmknk/landed';

/** The API a worker on another machine calls: this page's origin and `/api`. */
export function workerApiOrigin(origin: string): string {
    return `${origin}${apiUrl('')}`;
}

/**
 * The lines that start a worker from the Landed repository, with `token` and the API filled
 * in: clone and install, then `npm run dev:worker` with both in its environment.
 */
export function workerCommand({ token, api }: { readonly token: string; readonly api: string }) {
    return [
        `git clone ${LANDED_REPOSITORY} && cd landed && npm install`,
        `LANDED_TOKEN=${token} LANDED_API=${api} npm run dev:worker`,
    ].join('\n');
}
