import type { WorkerSummary } from '@landed/contracts';
import {
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { isOnline } from '@landed/web-workers';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

export interface SwitchWorkerDialogProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly currentWorkerId: string;
    readonly workers: readonly WorkerSummary[];
    readonly pending: boolean;
    readonly error: string | null;
    readonly onSwitch: (workerId: string) => void;
    /** Whether a worker has every repository the chat reads. */
    readonly fits: (worker: WorkerSummary) => boolean;
}

/**
 * "Switch worker": another online worker for the chat, and what that means — the new worker
 * starts without the earlier session; the conversation text goes along as context.
 */
export function SwitchWorkerDialog({
    open,
    onOpenChange,
    currentWorkerId,
    workers,
    pending,
    error,
    onSwitch,
    fits,
}: SwitchWorkerDialogProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const labelId = useId();
    const others = workers.filter((worker) => worker.id !== currentWorkerId);
    const usable = (worker: WorkerSummary) => isOnline(worker) && fits(worker);
    const firstOnline = others.find(usable)?.id ?? '';
    const [choice, setChoice] = useState<string | null>(null);
    const picked = choice ?? firstOnline;
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('chats.chat.cancel')} className="max-w-[30rem]">
                <DialogHeader>
                    <DialogTitle>{t('chats.chat.switchTitle')}</DialogTitle>
                    <DialogDescription>{t('chats.chat.switchText')}</DialogDescription>
                </DialogHeader>
                <DialogBody className="grid gap-1.5">
                    <span id={labelId} className="text-small font-semibold">
                        {t('chats.chat.switchTo')}
                    </span>
                    <Select value={picked} onValueChange={setChoice}>
                        <SelectTrigger aria-labelledby={labelId} className="w-full">
                            <SelectValue placeholder={t('chats.chat.noOtherWorker')} />
                        </SelectTrigger>
                        <SelectContent>
                            {others.map((worker) => (
                                <SelectItem
                                    key={worker.id}
                                    value={worker.id}
                                    disabled={!isOnline(worker)}
                                >
                                    {worker.name}
                                    {!isOnline(worker) && ` · ${t('chats.newChat.offline')}`}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {firstOnline === '' && (
                        <p className="text-small text-muted-foreground">
                            {t('chats.chat.noOtherWorker')}
                        </p>
                    )}
                    {error !== null && (
                        <p
                            role="alert"
                            className="rounded-sm bg-err-bg px-3 py-2 text-small text-err-text"
                        >
                            {error}
                        </p>
                    )}
                </DialogBody>
                <DialogFooter>
                    <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                        {t('chats.chat.cancel')}
                    </Button>
                    <Button
                        type="button"
                        disabled={picked === ''}
                        loading={pending}
                        onClick={() => onSwitch(picked)}
                    >
                        {t('chats.chat.switch')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
