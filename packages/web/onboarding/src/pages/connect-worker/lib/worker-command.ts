/** The npm package of the `landed` CLI. */
const CLI_PACKAGE = '@landed/cli';

/**
 * The command that starts a worker with the `landed` CLI through npx, with `token` and `host`
 * (this page's origin) filled in.
 */
export function workerCommand({ token, host }: { readonly token: string; readonly host: string }) {
    return `npx ${CLI_PACKAGE} worker --host ${host} --token ${token}`;
}
