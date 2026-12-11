import { Button } from '@landed/design-system';
import { ArrowRightLeft, Copy } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CatalogSkill } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { useAfterTransfer } from '../model/useAfterTransfer';
import { TransferSkillDialog, type TransferMode } from './TransferSkillDialog';

export interface TransferButtonsProps {
    readonly workspaceId: string;
    /** The skill to copy or move; undefined while it loads (the buttons are disabled). */
    readonly skill: CatalogSkill | undefined;
    /** Move removes the skill where it is; off where it cannot be removed (nothing to move). */
    readonly canMove?: boolean;
}

/** "Copy to…" and "Move to…" for one skill, with their dialog; done, the copy opens. */
export function TransferButtons({ workspaceId, skill, canMove = true }: TransferButtonsProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [mode, setMode] = useState<TransferMode | null>(null);
    const afterTransfer = useAfterTransfer();
    return (
        <>
            <Button
                type="button"
                variant="secondary"
                disabled={skill === undefined}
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
                    disabled={skill === undefined}
                    aria-haspopup="dialog"
                    onClick={() => setMode('move')}
                >
                    <ArrowRightLeft aria-hidden="true" className="size-3.5!" />
                    {t('transfer.moveTo')}
                </Button>
            )}
            {skill !== undefined && (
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
            )}
        </>
    );
}
