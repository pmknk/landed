import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { ItemAction } from '../../../shared/ui/ItemActionsMenu';
import type { FileCopy, FileIo } from '../api/file-io';
import { useAfterFileTransfer } from '../model/useAfterTransfer';
import type { ItemPlace } from '../model/item-place';
import { TransferFileDialog } from './TransferFileDialog';
import type { TransferMode } from './TransferSkillDialog';
import { transferActions } from './useTransferActions';

export interface TransferFileActionsProps {
    readonly workspaceId: string;
    readonly io: FileIo;
    /** The file to copy or move; undefined while it loads (the actions are disabled). */
    readonly copy: FileCopy | undefined;
    /** Move removes the file where it is; off where it cannot be removed. */
    readonly canMove?: boolean;
    readonly nameFor?: (place: ItemPlace, name: string) => string;
}

/**
 * "Copy to…" and "Move to…" for one agent or instruction file as menu actions, and their dialog
 * (render it beside the menu).
 */
export function useTransferFileActions({
    workspaceId,
    io,
    copy,
    canMove = true,
    nameFor,
}: TransferFileActionsProps): {
    readonly actions: readonly ItemAction[];
    readonly dialog: ReactNode;
} {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [mode, setMode] = useState<TransferMode | null>(null);
    const afterTransfer = useAfterFileTransfer();
    const actions = transferActions(t('transfer.copyTo'), t('transfer.moveTo'), {
        disabled: copy === undefined,
        canMove,
        open: setMode,
    });
    const dialog = copy !== undefined && (
        <TransferFileDialog
            workspaceId={workspaceId}
            io={io}
            copy={copy}
            mode={mode ?? 'copy'}
            open={mode !== null}
            onOpenChange={(open) => {
                if (!open) setMode(null);
            }}
            onDone={(done) => afterTransfer(mode ?? 'copy', done)}
            {...(nameFor ? { nameFor } : {})}
        />
    );
    return { actions, dialog };
}
