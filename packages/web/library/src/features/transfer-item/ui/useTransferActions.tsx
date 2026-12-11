import { ArrowRightLeft, Copy } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatalogSkill } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { ItemAction } from '../../../shared/ui/ItemActionsMenu';
import { useAfterTransfer } from '../model/useAfterTransfer';
import { TransferSkillDialog, type TransferMode } from './TransferSkillDialog';

export interface TransferActionsProps {
    readonly workspaceId: string;
    /** The skill to copy or move; undefined while it loads (the actions are disabled). */
    readonly skill: CatalogSkill | undefined;
    /** Move removes the skill where it is; off where it cannot be removed (nothing to move). */
    readonly canMove?: boolean;
}

/**
 * "Copy to…" and "Move to…" for one skill as menu actions, and their dialog (render it beside
 * the menu); done, the copy opens.
 */
export function useTransferActions({ workspaceId, skill, canMove = true }: TransferActionsProps): {
    readonly actions: readonly ItemAction[];
    readonly dialog: ReactNode;
} {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [mode, setMode] = useState<TransferMode | null>(null);
    const afterTransfer = useAfterTransfer();
    const actions = transferActions(t('transfer.copyTo'), t('transfer.moveTo'), {
        disabled: skill === undefined,
        canMove,
        open: setMode,
    });
    const dialog = skill !== undefined && (
        <TransferSkillDialog
            workspaceId={workspaceId}
            skill={skill}
            mode={mode ?? 'copy'}
            open={mode !== null}
            onOpenChange={(open) => {
                if (!open) setMode(null);
            }}
            onDone={(done) => afterTransfer(mode ?? 'copy', done)}
        />
    );
    return { actions, dialog };
}

/** The "Copy to…" and (when it can move) "Move to…" actions, each opening its dialog mode. */
export function transferActions(
    copyLabel: string,
    moveLabel: string,
    {
        disabled,
        canMove,
        open,
    }: {
        readonly disabled: boolean;
        readonly canMove: boolean;
        readonly open: (mode: TransferMode) => void;
    },
): readonly ItemAction[] {
    const copy: ItemAction = {
        key: 'copy',
        label: copyLabel,
        icon: <Copy aria-hidden="true" />,
        onSelect: () => open('copy'),
        disabled,
    };
    const move: ItemAction = {
        key: 'move',
        label: moveLabel,
        icon: <ArrowRightLeft aria-hidden="true" />,
        onSelect: () => open('move'),
        disabled,
    };
    return canMove ? [copy, move] : [copy];
}
