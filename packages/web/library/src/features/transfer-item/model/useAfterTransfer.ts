import { useNavigate } from '@tanstack/react-router';
import { useAnnounce } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { FileTransferDone } from '../ui/TransferFileDialog';
import type { TransferDone, TransferMode } from '../ui/TransferSkillDialog';
import { placeLabel } from './item-place';

/**
 * After a Copy, a Move or a Merge: says what happened (or `message`) and opens the skill where
 * it was written.
 */
export function useAfterTransfer() {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const navigate = useNavigate();
    return (mode: TransferMode, done: TransferDone, message?: string): void => {
        const place = placeLabel(done.place, t('location.landed'));
        const number = done.outcome.location === 'repo' ? done.outcome.result.pr?.number : null;
        announce(
            message !== undefined
                ? message
                : number != null
                  ? t('transfer.inPr', { place, number })
                  : mode === 'copy'
                    ? t('transfer.copied', { place })
                    : done.removed
                      ? t('transfer.moved', { place })
                      : t('transfer.movedKept', { place }),
            { snackbar: 'ok' },
        );
        if (done.outcome.location === 'landed') {
            void navigate({ to: '/skills/$skillId', params: { skillId: done.outcome.skill.id } });
        } else if (done.place.location === 'repo') {
            void navigate({
                to: '/skills/repo/$repositoryId/$folder',
                params: { repositoryId: done.place.repositoryId, folder: done.folder },
            });
        } else if (done.place.location === 'global') {
            void navigate({
                to: '/skills/global/$workerId/$folder',
                params: { workerId: done.place.workerId, folder: done.folder },
            });
        }
    };
}

/** After a file's Copy, Move or Merge: says what happened and opens it where it was written. */
export function useAfterFileTransfer() {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const navigate = useNavigate();
    return (mode: TransferMode, done: FileTransferDone, message?: string): void => {
        const place = placeLabel(done.place, t('location.landed'));
        const number = done.outcome.location === 'repo' ? done.outcome.result.pr?.number : null;
        announce(
            message ??
                (number != null
                    ? t('transfer.inPr', { place, number })
                    : mode === 'copy'
                      ? t('transfer.copied', { place })
                      : t('transfer.moved', { place })),
            { snackbar: 'ok' },
        );
        const { item } = done;
        if (item.kind === 'agent') {
            if (done.outcome.location === 'landed') {
                void navigate({ to: '/agents/$agentId', params: { agentId: done.outcome.id } });
            } else if (done.place.location === 'repo') {
                void navigate({
                    to: '/agents/repo/$repositoryId/$name',
                    params: { repositoryId: done.place.repositoryId, name: item.name },
                });
            } else if (done.place.location === 'global') {
                void navigate({
                    to: '/agents/global/$workerId/$name',
                    params: { workerId: done.place.workerId, name: item.name },
                });
            }
        } else if (item.kind === 'instruction') {
            if (done.outcome.location === 'landed') {
                void navigate({
                    to: '/instructions/$instructionId',
                    params: { instructionId: done.outcome.id },
                });
            } else if (done.place.location === 'repo') {
                void navigate({
                    to: '/instructions/repo/$repositoryId/$name',
                    params: { repositoryId: done.place.repositoryId, name: item.name },
                });
            } else if (done.place.location === 'global') {
                void navigate({
                    to: '/instructions/global/$workerId/$name',
                    params: { workerId: done.place.workerId, name: item.name },
                });
            }
        }
    };
}
