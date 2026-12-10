import type { WorkerSummary } from '@landed/contracts';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    type SelectTriggerProps,
} from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';
import { WorkerDot } from './WorkerDot';

export interface WorkerSelectProps extends Omit<SelectTriggerProps, 'value' | 'onChange'> {
    readonly workers: readonly WorkerSummary[];
    /** The chosen worker's id; empty for none. */
    readonly value: string;
    readonly onValueChange: (workerId: string) => void;
}

/**
 * A select over the workspace's workers, each with its status: a dot and the word at the
 * end ("Online"). The trigger takes the Field's id and ARIA wiring.
 */
export function WorkerSelect({ workers, value, onValueChange, ...trigger }: WorkerSelectProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    return (
        <Select value={value} onValueChange={onValueChange}>
            <SelectTrigger {...trigger}>
                <SelectValue placeholder={t('newProject.workerPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
                {workers.map((worker) => (
                    <SelectItem key={worker.id} value={worker.id}>
                        <span className="flex min-w-0 flex-1 items-center gap-2.5">
                            <WorkerDot status={worker.status} />
                            <span className="min-w-0 flex-1 truncate">{worker.name}</span>
                            <span className="ms-3 shrink-0 text-small text-muted-foreground">
                                {t(`workerStatus.${worker.status}`)}
                            </span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
