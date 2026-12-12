import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';

/**
 * Whether the signed-in person may create, edit, approve, discard and delete memories: an
 * Owner or an Admin, as for agents and skills; the API checks it too.
 */
export function useCanEditMemories(): boolean {
    return useCanEditLibrary();
}
