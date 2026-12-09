import type { CurrentSession } from '@landed/contracts';
import { shownWorkspace } from '../../../entities/workspace';
import { ONBOARDING_SEGMENT, OnboardingPath } from '../../../shared/config/onboarding-path';

/** The pathname of `path` (perhaps with its search) by its segments: no empty or trailing ones. */
function pathnameOf(path: string): string {
    const { pathname } = new URL(path, 'http://landed.invalid');
    return `/${pathname.split('/').filter(Boolean).join('/')}`;
}

/** Whether `pathname` is `/onboarding` or a page under it. */
function isUnderOnboarding(pathname: string): boolean {
    return pathname.split('/')[1] === ONBOARDING_SEGMENT;
}

/** The onboarding steps a person with a workspace may still open, but is never sent to. */
const STEPS_AFTER_WORKSPACE: readonly string[] = [OnboardingPath.ConnectWorker];

/**
 * Where a signed-in person on `path` must go instead, or nothing (TRD onboarding R1; ADR 0027).
 * The path asked for is never kept. Without a workspace, every page but the create-workspace
 * screen leads there. With one, the connect-a-worker step opens (it may be skipped, so it is
 * never forced); any other page under `/onboarding` leads to the workspace home.
 */
export function onboardingRedirect(
    session: Pick<CurrentSession, 'memberships'>,
    path: string,
): OnboardingPath | undefined {
    const pathname = pathnameOf(path);
    if (!shownWorkspace(session)) {
        return pathname === OnboardingPath.CreateWorkspace
            ? undefined
            : OnboardingPath.CreateWorkspace;
    }
    if (STEPS_AFTER_WORKSPACE.includes(pathname)) return undefined;
    return isUnderOnboarding(pathname) ? OnboardingPath.WorkspaceHome : undefined;
}
