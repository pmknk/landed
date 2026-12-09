import { useMutation } from '@tanstack/react-query';
import type { SignInWithPasswordInput } from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { SIGN_IN_MUTATION_KEY } from '../../../shared/api/auth-query-key';

/** `POST /api/auth/sign-in`: a 204 sets the session cookie; any refusal throws an ApiError. */
export function useSignInWithPassword() {
    const apiClient = useApiClient();
    return useMutation({
        mutationKey: SIGN_IN_MUTATION_KEY,
        mutationFn: (input: SignInWithPasswordInput) => apiClient.post('/auth/sign-in', input),
    });
}
