import { ShieldCheck, Terminal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../i18n/workers-messages';
import { workerCommand } from '../lib/worker-command';
import { CopyableCode } from './CopyableCode';

export interface TokenAndCommandProps {
    /** The worker's token, as the API issued it this once. */
    readonly token: string;
    /** Where the worker connects; this page's origin when not given. */
    readonly host?: string;
}

/** A muted line with a small icon before it. */
const NOTE = 'flex items-start gap-2 text-small text-muted-foreground';
const NOTE_ICON = 'mt-px size-3.5 shrink-0';

/**
 * A worker's new token and the command that starts the worker with it, on this page's origin,
 * each with Copy and a note: the token is shown once, the command runs until Ctrl+C. Held in
 * memory only: never stored, never in the address.
 */
export function TokenAndCommand({ token, host }: TokenAndCommandProps) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const command = workerCommand({ token, host: host ?? window.location.origin });
    return (
        <div className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
                <CopyableCode label={t('token.label')} code={token} copyLabel={t('token.copy')} />
                <p className={NOTE}>
                    <ShieldCheck aria-hidden="true" className={NOTE_ICON} />
                    <span>{t('token.note')}</span>
                </p>
            </div>
            <div className="flex flex-col gap-1.5">
                <CopyableCode
                    label={t('command.label')}
                    code={command}
                    copyLabel={t('command.copy')}
                />
                <p className={NOTE}>
                    <Terminal aria-hidden="true" className={NOTE_ICON} />
                    <span>{t('command.note')}</span>
                </p>
            </div>
        </div>
    );
}
