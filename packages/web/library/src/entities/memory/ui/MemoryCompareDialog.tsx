import { useQuery } from '@tanstack/react-query';
import type { Memory } from '@landed/contracts';
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { memoryQueries } from '../api/memory.queries';
import { MemoryStatusBadge } from './MemoryStatusBadge';

export interface MemoryCompareDialogProps {
    readonly workspaceId: string;
    /** The draft, with the approved memory it may contradict in `conflict`. */
    readonly draft: Memory;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
}

/** "Compare": the approved memory and the draft side by side — description and text. */
export function MemoryCompareDialog({
    workspaceId,
    draft,
    open,
    onOpenChange,
}: MemoryCompareDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const otherId = draft.conflict?.id ?? '';
    const other = useQuery({
        ...memoryQueries.detail(api, workspaceId, otherId),
        enabled: open && otherId !== '',
    });
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[60rem] gap-0 p-0">
                <DialogHeader className="gap-1 px-6 pt-6">
                    <DialogTitle className="text-h2">
                        {t('memoryCompare.title', {
                            draft: draft.name,
                            other: draft.conflict?.name ?? '',
                        })}
                    </DialogTitle>
                    <DialogDescription>{t('memoryCompare.text')}</DialogDescription>
                </DialogHeader>
                <DialogBody className="grid gap-4 px-6 py-5 md:grid-cols-2">
                    {other.data ? (
                        <Side memory={other.data} />
                    ) : (
                        <span aria-hidden="true" className="m-skel h-48 rounded-box" />
                    )}
                    <Side memory={draft} />
                </DialogBody>
            </DialogContent>
        </Dialog>
    );
}

function Side({ memory }: { readonly memory: Memory }) {
    return (
        <section
            aria-label={memory.name}
            className="flex min-w-0 flex-col gap-2 rounded-box border border-line p-3"
        >
            <p className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-mono-sm font-semibold">{memory.name}</span>
                <MemoryStatusBadge status={memory.status} />
            </p>
            <p className="text-small text-text-2">{memory.description}</p>
            <pre className="max-h-96 overflow-auto rounded-box bg-surface p-2.5 font-mono text-mono-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                {memory.body}
            </pre>
        </section>
    );
}
