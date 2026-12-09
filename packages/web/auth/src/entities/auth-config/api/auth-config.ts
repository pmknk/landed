import { AuthConfig } from '@landed/contracts';
import { ApiError, type ApiClient, type RequestOptions } from '@landed/web-shell';

/**
 * Nothing is allowed that the deployment has not said it allows: without a config, sign-up
 * counts as closed.
 */
const WITHOUT_CONFIG: AuthConfig = { signup: false };

/**
 * The deployment's auth config (`GET /api/auth/config`): whether new accounts may be created.
 * When it cannot be loaded (a network, server or contract error), the config without it, with
 * no error shown: the pages then treat sign-up as closed. A cancel is rethrown as it is.
 */
export async function authConfig(api: ApiClient, options?: RequestOptions): Promise<AuthConfig> {
    try {
        return await api.get('/auth/config', AuthConfig, options);
    } catch (error) {
        if (error instanceof ApiError) return WITHOUT_CONFIG;
        throw error;
    }
}
