import type { Role } from '@landed/contracts';
import type { AppLayoutDock } from '@landed/web-shell';
import { AskAi } from '../ui/AskAi';
import { clampSize, MIN_PAGE_BESIDE_DOCK, useDockState, useWindowWidth } from './dock-state';

/**
 * "Ask AI" for the workspace frame's dock (ADR 0017): the floating button, or the open panel
 * and the room the frame keeps free for it. It stays as it is across pages. A panel at the
 * right floats over the page when the window is too narrow to keep the page beside it.
 */
export function useAskAiDock(workspaceId: string, role: Role | undefined): AppLayoutDock {
    const { state, change } = useDockState(workspaceId);
    const width = useWindowWidth();
    const size = clampSize(state.side, state.sizes[state.side]);
    const beside = state.side === 'bottom' || width - size >= MIN_PAGE_BESIDE_DOCK;
    return {
        node: <AskAi workspaceId={workspaceId} role={role} state={state} change={change} />,
        side: state.side,
        size: state.open && beside ? size : 0,
    };
}
