import { useMutation } from '@tanstack/react-query';
import type { SignUpInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { SIGN_UP_MUTATION_KEY } from '../../../shared/api/auth-query-key';

/**
 * `POST /api/auth/sign-up`: a 204 creates the account and sets the session cookie; any
 * refusal throws an ApiError.
 */
export function useSignUp() {
    const apiClient = useApiClient();
    return useMutation({
        mutationKey: SIGN_UP_MUTATION_KEY,
        mutationFn: (input: SignUpInput) => apiClient.post('/auth/sign-up', input),
    });
}
