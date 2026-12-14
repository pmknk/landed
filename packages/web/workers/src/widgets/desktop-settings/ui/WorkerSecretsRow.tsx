import type { LandedDesktopBridge, WorkerSecretsInfo } from '@landed/contracts';
import { Button, Input } from '@landed/design-system';
import { KeyRound, Trash2 } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';

const NAME = /^[A-Z][A-Z0-9_]*$/;

const messageOf = (error: unknown): string =>
    (error instanceof Error ? error.message : String(error)).replace(
        /^Error invoking remote method '[^']+': (Error: )?/,
        '',
    );

/**
 * Settings → Desktop → Worker secrets: the secrets this computer's workers read (the file
 * `landed secret` keeps). Names only are shown; a value is typed, sent once and never shown.
 */
export function WorkerSecretsRow({ bridge }: { readonly bridge: LandedDesktopBridge }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const [info, setInfo] = useState<WorkerSecretsInfo | null>(null);
    const [name, setName] = useState('');
    const [value, setValue] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const nameId = useId();
    const valueId = useId();

    useEffect(() => {
        bridge.workerSecrets
            .list()
            .then(setInfo, (failure: unknown) => setError(messageOf(failure)));
    }, [bridge]);

    const run = async (action: () => Promise<WorkerSecretsInfo>) => {
        setBusy(true);
        setError(null);
        try {
            setInfo(await action());
            return true;
        } catch (failure) {
            setError(messageOf(failure));
            return false;
        } finally {
            setBusy(false);
        }
    };
    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!NAME.test(name)) {
            setError(t('desktopSettings.secretsNameInvalid'));
            return;
        }
        if (value === '') return;
        if (await run(() => bridge.workerSecrets.set(name, value))) {
            setName('');
            setValue('');
        }
    };

    return (
        <>
            {info?.error != null && (
                <p role="alert" className="text-small text-err-text">
                    {info.error}
                </p>
            )}
            {info !== null && info.names.length === 0 && info.error === null && (
                <p className="text-small text-muted-foreground">
                    {t('desktopSettings.secretsNone')}
                </p>
            )}
            {info !== null && info.names.length > 0 && (
                <ul className="flex flex-col gap-1" aria-label={t('desktopSettings.secrets')}>
                    {info.names.map((secret) => (
                        <li key={secret} className="flex items-center gap-2">
                            <KeyRound
                                aria-hidden="true"
                                className="size-3.5 text-muted-foreground"
                            />
                            <span className="min-w-0 flex-1 font-mono text-mono-sm">{secret}</span>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={busy}
                                aria-label={t('desktopSettings.secretsRemove', { name: secret })}
                                onClick={() => void run(() => bridge.workerSecrets.unset(secret))}
                            >
                                <Trash2 aria-hidden="true" />
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
            <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void save(event)}>
                <div className="flex flex-col gap-1">
                    <label htmlFor={nameId} className="text-small text-muted-foreground">
                        {t('desktopSettings.secretsName')}
                    </label>
                    <Input
                        id={nameId}
                        value={name}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="JIRA_TOKEN"
                        onChange={(event) => setName(event.target.value.toUpperCase())}
                        className="w-48 font-mono"
                    />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <label htmlFor={valueId} className="text-small text-muted-foreground">
                        {t('desktopSettings.secretsValue')}
                    </label>
                    <Input
                        id={valueId}
                        type="password"
                        value={value}
                        autoComplete="new-password"
                        onChange={(event) => setValue(event.target.value)}
                        className="min-w-0 font-mono"
                    />
                </div>
                <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={busy || name === '' || value === ''}
                >
                    {t('desktopSettings.secretsSave')}
                </Button>
            </form>
            {error !== null && (
                <p role="alert" className="text-small text-err-text">
                    {error}
                </p>
            )}
            {info !== null && info.path !== '' && (
                <p className="text-small text-muted-foreground">
                    {t('desktopSettings.secretsWhere', { path: info.path })}
                </p>
            )}
        </>
    );
}
