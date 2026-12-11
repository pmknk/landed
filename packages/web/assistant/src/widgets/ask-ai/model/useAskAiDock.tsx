import type { Role } from '@landed/contracts';
import type { AppLayoutDock } from '@landed/web-shell';
import { AskAi } from '../ui/AskAi';
import { clampSize, useDockState } from './dock-state';

/**
 * "Ask AI" for the workspace frame's dock (ADR 0017): the floating button, or the open panel
 * and the room the frame keeps free for it. It stays as it is across pages.
 */
export function useAskAiDock(workspaceId: string, role: Role | undefined): AppLayoutDock {
    const { state, change } = useDockState(workspaceId);
    return {
        node: <AskAi workspaceId={workspaceId} role={role} state={state} change={change} />,
        side: state.side,
        size: state.open ? clampSize(state.side, state.sizes[state.side]) : 0,
    };
}
