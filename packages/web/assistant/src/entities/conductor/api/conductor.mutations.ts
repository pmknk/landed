import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
    ConductorSessionView,
    ConductorTypeSettings,
    type AnswerConductorInput,
    type ConductorActionInput,
    type EditConductorStepInput,
    type StartConductorInput,
} from '@landed/contracts';
import { useApiClient } from '@landed/web-shell';
import { z } from 'zod';
import { CONDUCTOR_QUERY_ROOT, conductorPath, sessionPath } from './conductor.queries';

/** Puts the session the API answered with in the cache (under its id and its ticket key). */
function useStore(workspaceId: string) {
    const queryClient = useQueryClient();
    return async (session: ConductorSessionView) => {
        for (const key of [session.id, session.ticket.key]) {
            queryClient.setQueryData(
                [...CONDUCTOR_QUERY_ROOT, 'detail', workspaceId, key],
                session,
            );
        }
        await queryClient.invalidateQueries({
            queryKey: [...CONDUCTOR_QUERY_ROOT, 'list', workspaceId],
        });
    };
}

/** `POST …/conductor/sessions`: a new session (and its ticket). */
export function useStartConductor(workspaceId: string) {
    const api = useApiClient();
    const store = useStore(workspaceId);
    return useMutation({
        mutationFn: (input: StartConductorInput) =>
            api.post(`${conductorPath(workspaceId)}/sessions`, input, ConductorSessionView),
        onSuccess: store,
    });
}

/** The actions of one session: answer, steer, edit a step, the buttons, saves. */
export function useConductorActions(workspaceId: string, sessionId: string) {
    const api = useApiClient();
    const store = useStore(workspaceId);
    const path = sessionPath(workspaceId, sessionId);
    const usePost = <T>(suffix: string) =>
        useMutation({
            mutationFn: (input: T) => api.post(`${path}/${suffix}`, input, ConductorSessionView),
            onSuccess: store,
        });
    return {
        answer: usePost<AnswerConductorInput>('answer'),
        steer: usePost<{ text: string }>('steer'),
        editStep: usePost<EditConductorStepInput>('steps'),
        act: usePost<Partial<ConductorActionInput> & Pick<ConductorActionInput, 'action'>>(
            'actions',
        ),
        savePipeline: usePost<{ name: string }>('save-pipeline'),
        saveDraft: usePost<{ name: string }>('save-draft'),
    };
}

/** `PUT …/conductor/projects/:projectId/types`. */
export function useSaveConductorTypes(workspaceId: string, projectId: string) {
    const api = useApiClient();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (types: readonly ConductorTypeSettings[]) =>
            api.put(
                `${conductorPath(workspaceId)}/projects/${encodeURIComponent(projectId)}/types`,
                { types },
                z.array(ConductorTypeSettings),
            ),
        onSuccess: (types) =>
            queryClient.setQueryData(
                [...CONDUCTOR_QUERY_ROOT, 'types', workspaceId, projectId],
                types,
            ),
    });
}
