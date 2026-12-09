import { useMutation } from '@tanstack/react-query';
import { useApiClient } from '@landed/web-shell';
import { SIGN_OUT_MUTATION_KEY } from '../../../shared/api/auth-query-key';

export interface SignOutCallbacks {
    readonly onSuccess?: () => void;
    readonly onError?: (error: Error) => void;
}

/**
 * `POST /api/auth/sign-out`: a 204 ends the session on the server (R10). The callbacks belong
 * to the mutation, not to the press, so they still run when the button is gone before the
 * answer comes (Sign out in a menu that was closed meanwhile).
 */
export function useSignOut(callbacks: SignOutCallbacks = {}) {
    const apiClient = useApiClient();
    return useMutation({
        mutationKey: SIGN_OUT_MUTATION_KEY,
        mutationFn: () => apiClient.post('/auth/sign-out', undefined),
        ...callbacks,
    });
}
