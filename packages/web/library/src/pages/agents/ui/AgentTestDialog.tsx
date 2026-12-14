import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { AgentTestPanel } from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** The agent a row's "Test run" runs, as a test run takes it. */
export interface AgentTestSubject {
    readonly name: string;
    /** Its settings: a Landed agent's, or an agent file's as Landed maps it. */
    readonly settings: unknown;
    /** What the dialog says of it: where it comes from and how it runs. */
    readonly text: string;
    /** A machine's agent runs only on its own worker. */
    readonly onlyWorkerId?: string;
}

export interface AgentTestDialogProps {
    readonly workspaceId: string;
    /** The agent to try; null closes the dialog. */
    readonly subject: AgentTestSubject | null;
    readonly onClose: () => void;
}

/**
 * "Test run" from a row of the Agents page: the agent's test panel (worker, project, task,
 * cost) in a dialog, without saving anything.
 */
export function AgentTestDialog({ workspaceId, subject, onClose }: AgentTestDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog
            open={subject !== null}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <DialogContent closeLabel={t('close')} className="max-w-[40rem] gap-0 p-0">
                {subject !== null && (
                    <>
                        <DialogHeader className="gap-1 px-6 pt-6">
                            <DialogTitle className="text-h2">
                                {t('groups.agents.testTitle', { name: subject.name })}
                            </DialogTitle>
                            <DialogDescription>{subject.text}</DialogDescription>
                        </DialogHeader>
                        <DialogBody className="px-6 py-5">
                            <AgentTestPanel
                                workspaceId={workspaceId}
                                agent={subject.settings}
                                title={t('groups.agents.testPanel')}
                                {...(subject.onlyWorkerId === undefined
                                    ? {}
                                    : { onlyWorkerId: subject.onlyWorkerId })}
                            />
                        </DialogBody>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}
