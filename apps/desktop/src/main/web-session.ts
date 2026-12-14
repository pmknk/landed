import { session } from 'electron';
import type { LocalApi } from './local-api.js';
import { log } from './log.js';

// Signs the app's window in as the local Owner: the main process starts a session through the
// desktop route (loopback + the per-launch secret) and puts its token in the window's cookie
// jar, exactly the cookie a password sign-in sets. The page never sees the token.

const SESSION_COOKIE = '__Host-landed_session';

export async function signInWindow(api: LocalApi, origin: string, email: string): Promise<void> {
    const { token, expiresAt } = await api.desktopSession(email);
    await session.defaultSession.cookies.set({
        url: `${origin}/`,
        name: SESSION_COOKIE,
        value: token,
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
        expirationDate: Math.floor(new Date(expiresAt).getTime() / 1000),
    });
    log('Signed the window in as the local Owner.');
}
