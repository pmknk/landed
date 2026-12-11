import { Button } from '@landed/design-system';
import { ArrowRightLeft, Copy } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { FileCopy, FileIo } from '../api/file-io';
import { useAfterFileTransfer } from '../model/useAfterTransfer';
import type { ItemPlace } from '../model/item-place';
import { TransferFileDialog } from './TransferFileDialog';
import type { TransferMode } from './TransferSkillDialog';

export interface TransferFileButtonsProps {
    readonly workspaceId: string;
    readonly io: FileIo;
    /** The file to copy or move; undefined while it loads (the buttons are disabled). */
    readonly copy: FileCopy | undefined;
    /** Move removes the file where it is; off where it cannot be removed. */
    readonly canMove?: boolean;
    readonly nameFor?: (place: ItemPlace, name: string) => string;
}

/** "Copy to…" and "Move to…" for one agent or instruction file, with their dialog. */
export function TransferFileButtons({
    workspaceId,
    io,
    copy,
    canMove = true,
    nameFor,
}: TransferFileButtonsProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [mode, setMode] = useState<TransferMode | null>(null);
    const afterTransfer = useAfterFileTransfer();
    return (
        <>
            <Button
                type="button"
                variant="secondary"
                disabled={copy === undefined}
                aria-haspopup="dialog"
                onClick={() => setMode('copy')}
            >
                <Copy aria-hidden="true" className="size-3.5!" />
                {t('transfer.copyTo')}
            </Button>
            {canMove && (
                <Button
                    type="button"
                    variant="secondary"
                    disabled={copy === undefined}
                    aria-haspopup="dialog"
                    onClick={() => setMode('move')}
                >
                    <ArrowRightLeft aria-hidden="true" className="size-3.5!" />
                    {t('transfer.moveTo')}
                </Button>
            )}
            {copy !== undefined && (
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
            )}
        </>
    );
}
