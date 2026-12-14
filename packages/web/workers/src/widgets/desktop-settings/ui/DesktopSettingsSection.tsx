import type { DesktopUpdateState, SetupCheck } from '@landed/contracts';
import { Button, Input, SettingsSection, SettingsSectionBody, Switch } from '@landed/design-system';
import { useDesktopBridge, useDesktopUpdate } from '@landed/web-shell';
import { AlertTriangle, CheckCircle2, FolderOpen, RefreshCw } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useDesktopInfo } from '../../../entities/local-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { WorkerSecretsRow } from './WorkerSecretsRow';

const CHECK_NAMES: Record<SetupCheck['id'], string> = {
    claude: 'Claude Code',
    git: 'git',
    gh: 'gh',
    npx: 'uvx',
    node: 'Node',
};

/** One row: what it is on the left, its controls on the right. */
function Row({
    title,
    hint,
    children,
}: {
    readonly title: string;
    readonly hint: string;
    readonly children: ReactNode;
}) {
    return (
        <div className="grid gap-x-8 gap-y-2 border-t border-line pt-5 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
            <div>
                <h3 className="font-semibold">{title}</h3>
                <p className="text-small text-muted-foreground">{hint}</p>
            </div>
            <div className="flex min-w-0 flex-col gap-2.5">{children}</div>
        </div>
    );
}

function SwitchLine({
    label,
    checked,
    disabled,
    onChange,
}: {
    readonly label: string;
    readonly checked: boolean;
    readonly disabled?: boolean;
    readonly onChange: (checked: boolean) => void;
}) {
    const id = useId();
    return (
        <div className="flex items-center gap-3">
            <Switch
                id={id}
                checked={checked}
                disabled={disabled}
                onChange={(event) => onChange(event.target.checked)}
            />
            <label htmlFor={id}>{label}</label>
        </div>
    );
}

function PathLine({ path, action }: { readonly path: string; readonly action: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <Input
                readOnly
                value={path}
                aria-label={path}
                className="min-w-0 flex-1 font-mono text-mono-sm"
            />
            {action}
        </div>
    );
}

/** Where updates are, in a few words; nothing before the first check. */
function UpdateNote({ update }: { readonly update: DesktopUpdateState | null }) {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    let text = '';
    switch (update?.state) {
        case 'checking':
            text = t('desktopSettings.update.checking');
            break;
        case 'latest':
            text = t('desktopSettings.update.latest', { version: update.version });
            break;
        case 'downloading':
            text = t('desktopSettings.update.downloading', {
                version: update.version,
                transferred: update.transferredMb,
                total: update.totalMb,
            });
            break;
        case 'ready':
            text = t('desktopSettings.update.ready', { version: update.version });
            break;
        case 'manual':
            text = t('desktopSettings.update.manual', { version: update.version });
            break;
        case 'error':
            text = t('desktopSettings.update.error', { message: update.message });
            break;
        default:
            text = '';
    }
    return text === '' ? null : <span className="text-muted-foreground"> · {text}</span>;
}

/**
 * Settings → Desktop (Landed Desktop only): start at login and the tray, the data folder, the
 * ports, network access, the workers' secrets, the logs folder, the setup checks and the version with updates.
 */
export function DesktopSettingsSection() {
    const { t } = useTranslation(WORKERS_NAMESPACE);
    const bridge = useDesktopBridge();
    const info = useDesktopInfo();
    const update = useDesktopUpdate();
    const [checks, setChecks] = useState<readonly SetupCheck[] | null>(null);
    const [appPort, setAppPort] = useState('');
    const [databasePort, setDatabasePort] = useState('');
    const [portsError, setPortsError] = useState(false);
    const appPortId = useId();
    const databasePortId = useId();

    useEffect(() => {
        if (info === undefined) return;
        setAppPort(String(info.ports.app));
        setDatabasePort(String(info.ports.database));
    }, [info]);
    useEffect(() => {
        void bridge?.setupChecks().then(setChecks);
    }, [bridge]);

    if (bridge === null || info === undefined) return null;

    const applyPorts = () => {
        const ports = { app: Number(appPort), database: Number(databasePort) };
        const valid = (port: number) => Number.isInteger(port) && port >= 1024 && port <= 65535;
        if (!valid(ports.app) || !valid(ports.database) || ports.app === ports.database) {
            setPortsError(true);
            return;
        }
        setPortsError(false);
        void bridge.setPorts(ports);
    };
    const passed = checks?.filter((check) => check.status === 'ok') ?? [];
    const missing = checks?.filter((check) => check.status !== 'ok') ?? [];
    const portsChanged =
        appPort !== String(info.ports.app) || databasePort !== String(info.ports.database);

    return (
        <SettingsSection
            title={t('desktopSettings.title')}
            description={t('desktopSettings.description')}
        >
            <span id="desktop" className="sr-only" />
            <SettingsSectionBody>
                <Row
                    title={t('desktopSettings.startAtLogin')}
                    hint={t('desktopSettings.startAtLoginHint')}
                >
                    <SwitchLine
                        label={t('desktopSettings.startAtLoginSwitch')}
                        checked={info.startAtLogin}
                        disabled={info.platform === 'linux'}
                        onChange={(checked) =>
                            void bridge.setPreferences({ startAtLogin: checked })
                        }
                    />
                    {info.platform === 'linux' && (
                        <p className="text-small text-muted-foreground">
                            {t('desktopSettings.startAtLoginLinux')}
                        </p>
                    )}
                    <SwitchLine
                        label={t('desktopSettings.keepInTray')}
                        checked={info.keepInTray}
                        onChange={(checked) => void bridge.setPreferences({ keepInTray: checked })}
                    />
                </Row>
                <Row
                    title={t('desktopSettings.dataFolder')}
                    hint={t('desktopSettings.dataFolderHint')}
                >
                    <PathLine
                        path={info.dataDir}
                        action={
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => void bridge.openFolder('data')}
                            >
                                <FolderOpen aria-hidden="true" />
                                {t('desktopSettings.openData')}
                            </Button>
                        }
                    />
                </Row>
                <Row title={t('desktopSettings.ports')} hint={t('desktopSettings.portsHint')}>
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="flex flex-col gap-1">
                            <label htmlFor={appPortId} className="text-small text-muted-foreground">
                                {t('desktopSettings.appPort')}
                            </label>
                            <Input
                                id={appPortId}
                                inputMode="numeric"
                                value={appPort}
                                onChange={(event) => setAppPort(event.target.value)}
                                className="w-28 font-mono"
                                aria-invalid={portsError || undefined}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label
                                htmlFor={databasePortId}
                                className="text-small text-muted-foreground"
                            >
                                {t('desktopSettings.databasePort')}
                            </label>
                            <Input
                                id={databasePortId}
                                inputMode="numeric"
                                value={databasePort}
                                onChange={(event) => setDatabasePort(event.target.value)}
                                className="w-28 font-mono"
                                aria-invalid={portsError || undefined}
                            />
                        </div>
                        {portsChanged && (
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={applyPorts}
                            >
                                {t('desktopSettings.applyPorts')}
                            </Button>
                        )}
                    </div>
                    {portsError && (
                        <p role="alert" className="text-small text-err-text">
                            {t('desktopSettings.portsInvalid')}
                        </p>
                    )}
                </Row>
                <Row title={t('desktopSettings.network')} hint={t('desktopSettings.networkHint')}>
                    <SwitchLine
                        label={t('desktopSettings.networkSwitch')}
                        checked={info.lan.enabled}
                        onChange={(checked) => void bridge.setLanAccess(checked)}
                    />
                    <p className="flex gap-2 rounded-box border border-warn-line bg-warn-bg px-3 py-2 text-small text-warn-text">
                        <AlertTriangle aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        {t('desktopSettings.networkWarning', {
                            address: info.lan.address ?? '—',
                            port: info.ports.app,
                        })}
                    </p>
                </Row>
                <Row title={t('desktopSettings.secrets')} hint={t('desktopSettings.secretsHint')}>
                    <WorkerSecretsRow bridge={bridge} />
                </Row>
                <Row title={t('desktopSettings.logs')} hint={t('desktopSettings.logsHint')}>
                    <PathLine
                        path={info.logsDir}
                        action={
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => void bridge.openFolder('logs')}
                            >
                                <FolderOpen aria-hidden="true" />
                                {t('desktopSettings.openLogs')}
                            </Button>
                        }
                    />
                </Row>
                <Row title={t('desktopSettings.checks')} hint={t('desktopSettings.checksHint')}>
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                            {checks === null ? (
                                t('desktopSettings.checking')
                            ) : (
                                <>
                                    <CheckCircle2
                                        aria-hidden="true"
                                        className={`size-4 shrink-0 ${missing.some((check) => check.required) ? 'text-err' : 'text-ok'}`}
                                    />
                                    {[
                                        t('desktopSettings.checksSummary', {
                                            passed: passed.length,
                                            count: checks.length,
                                        }),
                                        missing.length > 0
                                            ? t('desktopSettings.checksMissing', {
                                                  names: missing
                                                      .map((check) => CHECK_NAMES[check.id])
                                                      .join(', '),
                                              })
                                            : '',
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </>
                            )}
                        </span>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void bridge.openSetupChecks()}
                        >
                            {t('desktopSettings.runChecks')}
                        </Button>
                    </div>
                </Row>
                <Row title={t('desktopSettings.version')} hint={t('desktopSettings.versionHint')}>
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="min-w-0 flex-1">
                            <span className="font-semibold">
                                {t('desktopSettings.versionLine', {
                                    version: info.version,
                                    platform: info.platform,
                                    arch: info.arch,
                                })}
                            </span>
                            <UpdateNote update={update} />
                        </span>
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void bridge.updates.check()}
                        >
                            <RefreshCw aria-hidden="true" />
                            {t('desktopSettings.checkUpdates')}
                        </Button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <SwitchLine
                            label={t('desktopSettings.autoUpdate')}
                            checked={info.autoUpdate}
                            onChange={(checked) =>
                                void bridge.setPreferences({ autoUpdate: checked })
                            }
                        />
                        <a
                            href={info.releasesUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-small text-link underline"
                        >
                            {t('desktopSettings.releaseNotes')}
                        </a>
                    </div>
                </Row>
            </SettingsSectionBody>
        </SettingsSection>
    );
}
