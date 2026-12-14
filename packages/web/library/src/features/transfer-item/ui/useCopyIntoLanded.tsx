import { useAnnounce } from '@landed/web-shell';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatalogSkill, FileItemKind } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useFileIo } from '../api/file-io';
import { useLandedFiles } from '../api/landed-files';
import { TransferFileDialog } from './TransferFileDialog';
import { TransferSkillDialog } from './TransferSkillDialog';

/**
 * "Copy into Landed" for the agent or instruction files of a list: `start` with a row's key
 * opens the copy dialog with Landed as the only target. Done, the list stays where it is (both
 * copies are listed) and says so.
 */
export function useCopyFileIntoLanded(
    workspaceId: string,
    kind: FileItemKind,
): {
    readonly ready: boolean;
    readonly start: (rowKey: string) => void;
    readonly dialog: ReactNode;
} {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const io = useFileIo(workspaceId, kind, useLandedFiles(workspaceId, kind));
    const [rowKey, setRowKey] = useState<string | null>(null);
    const copy = io.copies?.find((one) => one.location !== 'landed' && one.key === rowKey);
    const dialog = copy !== undefined && (
        <TransferFileDialog
            workspaceId={workspaceId}
            io={io}
            copy={copy}
            mode="copy"
            toLanded
            open={rowKey !== null}
            onOpenChange={(open) => {
                if (!open) setRowKey(null);
            }}
            onDone={(done) =>
                announce(t('groups.copiedNow', { name: done.item.name }), { snackbar: 'ok' })
            }
        />
    );
    return { ready: io.ready, start: setRowKey, dialog };
}

/** "Copy into Landed" for the skills of a list, as `useCopyFileIntoLanded` for files. */
export function useCopySkillIntoLanded(workspaceId: string): {
    readonly start: (skill: CatalogSkill) => void;
    readonly dialog: ReactNode;
} {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const [skill, setSkill] = useState<CatalogSkill | null>(null);
    const dialog = skill !== null && (
        <TransferSkillDialog
            workspaceId={workspaceId}
            skill={skill}
            mode="copy"
            toLanded
            open
            onOpenChange={(open) => {
                if (!open) setSkill(null);
            }}
            onDone={(done) =>
                announce(t('groups.copiedNow', { name: done.folder }), { snackbar: 'ok' })
            }
        />
    );
    return { start: setSkill, dialog };
}
