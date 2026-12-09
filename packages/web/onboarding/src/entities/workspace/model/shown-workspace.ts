import type { CurrentSession } from '@landed/contracts';

/** One of the session's memberships: a workspace and the user's role in it. */
export type ShownWorkspace = CurrentSession['memberships'][number];

/**
 * The workspace the signed-in pages show (TRD Screens › Workspace home; Open questions): the
 * session's first membership, in the order the API lists them (by name), until a workspace
 * switcher exists. Nothing for a session without one, which the session guard never lets
 * reach the workspace's pages.
 */
export function shownWorkspace(
    session: Pick<CurrentSession, 'memberships'>,
): ShownWorkspace | undefined {
    return session.memberships[0];
}
