import type { PageSummary } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Pin, PinOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';
import { useUpdatePlacements } from '../api/update-placements.mutation';

/** "Pin to workspace" / "Unpin from workspace": an Owner's or an Admin's toggle. */
export function PinToWorkspaceButton({
    workspaceId,
    page,
}: {
    readonly workspaceId: string;
    readonly page: PageSummary;
}) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdatePlacements(workspaceId, page.id);
    const pinned = page.placements.workspace;
    return (
        <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={update.isPending}
            aria-pressed={pinned}
            onClick={() =>
                update.mutate(
                    { ...page.placements, workspace: !pinned },
                    {
                        onSuccess: () =>
                            announce(t(pinned ? 'pin.workspaceRemoved' : 'pin.workspaceAdded')),
                        onError: () => announce(t('pin.failed')),
                    },
                )
            }
        >
            {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
            {t(pinned ? 'pin.fromWorkspace' : 'pin.toWorkspace')}
        </Button>
    );
}
