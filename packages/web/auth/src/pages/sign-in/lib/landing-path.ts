import { AuthPath } from '../../../shared/config/auth-path';

/** Where a person lands once signed in: the safe `returnTo`, or the signed-in page (R7, R8). */
export function landingPath(returnTo: string | undefined): string {
    return returnTo ?? AuthPath.Landing;
}
