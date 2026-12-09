/** Where the CLI's code lives until the `landed` npm package exists. */
const LANDED_REPOSITORY = 'https://github.com/pmknk/landed';

/**
 * The lines that start a worker with the `landed` CLI from the Landed repository, with
 * `token` and `host` (this page's origin) filled in: clone and install, then
 * `landed worker`, as `npm run landed -- worker` until the CLI is on npm.
 */
export function workerCommand({ token, host }: { readonly token: string; readonly host: string }) {
    return [
        `git clone ${LANDED_REPOSITORY} && cd landed && npm install`,
        `npm run landed -- worker --host ${host} --token ${token}`,
    ].join('\n');
}
