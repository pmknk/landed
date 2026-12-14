import type { WorkerSummary } from '@landed/contracts';
import { Button, Switch } from '@landed/design-system';
import { useDesktopBridge } from '@landed/web-shell';
import { AlertTriangle, Network } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDesktopInfo } from '../../../entities/local-worker';
import { isOnline, relativeTime, useNow, WorkerStatusBadge } from '../../../entities/worker';
import { AddWorkerDialog } from '../../../features/add-worker';
import { WORKERS_NAMESPACE } from '../../../shared/i18n/workers-messages';
import { CopyableCode } from '../../../shared/ui/CopyableCode';

export interface OtherMachinesSectionProps {
    readonly workspaceId: string;
    /** The workspace's workers that do not run on this computer. */
    readonly workers: readonly WorkerSummary[];
}

/**
 * Landed Desktop's "Other machines": workers people started themselves on other computers, how
 * to connect one, and "Allow access from my network" (off by default; turning it on asks
 * first, natively). The command, with this computer's network address, shows only once it is on.
 */
export function OtherMachinesSection({ workspaceId, workers }: OtherMachinesSectionProps) {
    const { t, i18n } = useTranslation(WORKERS_NAMESPACE);
    const bridge = useDesktopBridge();
    const info = useDesktopInfo();
    const now = useNow(10_000);
    const headingId = useId();
    const switchId = useId();
    const [adding, setAdding] = useState(false);
    const [busy, setBusy] = useState(false);
    const lan = info?.lan.enabled ?? false;
    const address = info?.lan.address ?? t('otherMachines.noAddress');
    const host = `http://${info?.lan.address ?? '<this-computer>'}:${info?.ports.app ?? 4310}`;

    const toggle = async (enabled: boolean) => {
        if (bridge === null) return;
        setBusy(true);
        try {
            await bridge.setLanAccess(enabled);
        } finally {
            setBusy(false);
        }
    };

    return (
        <section
            aria-labelledby={headingId}
            className="flex flex-col overflow-hidden rounded-box border border-line bg-background"
        >
            <header className="flex items-center gap-3 border-b border-line px-4 py-3">
                <Network aria-hidden="true" className="size-4 text-muted-foreground" />
                <div>
                    <h2 id={headingId} className="text-h3">
                        {t('otherMachines.heading')}
                    </h2>
                    <p className="text-small text-muted-foreground">{t('otherMachines.subline')}</p>
                </div>
            </header>
            {workers.length === 0 ? (
                <p className="border-b border-line px-4 py-3 text-muted-foreground">
                    {t('otherMachines.none')}
                </p>
            ) : (
                <ul className="flex flex-col border-b border-line">
                    {workers.map((worker) => (
                        <li
                            key={worker.id}
                            className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0"
                        >
                            <span className="w-[8.5rem] truncate font-mono font-semibold">
                                {worker.name}
                            </span>
                            <WorkerStatusBadge status={worker.status} />
                            <span className="min-w-0 flex-1 text-small text-muted-foreground">
                                {!isOnline(worker) && !lan && (
                                    <span className="block text-text-2">
                                        {t('otherMachines.networkOff')}
                                    </span>
                                )}
                                {[
                                    worker.host?.hostname,
                                    worker.host?.os,
                                    worker.lastSeenAt
                                        ? t('otherMachines.lastSeen', {
                                              when: relativeTime(
                                                  worker.lastSeenAt,
                                                  now,
                                                  i18n.language,
                                              ),
                                          })
                                        : '',
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
            <div className="grid gap-4 px-4 py-4 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-2">
                    <h3 className="font-semibold">{t('otherMachines.howTo')}</h3>
                    <ol className="flex list-decimal flex-col gap-1 ps-5 text-text-2">
                        <li>
                            {t('otherMachines.step1', {
                                address: `${address}:${info?.ports.app ?? 4310}`,
                            })}
                        </li>
                        <li>{t('otherMachines.step2')}</li>
                    </ol>
                    {lan ? (
                        <>
                            <CopyableCode
                                label={t('otherMachines.commandLabel')}
                                code={`landed worker --token landed_wk_… --host ${host}`}
                                copyLabel={t('command.copy')}
                            />
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="self-start"
                                onClick={() => setAdding(true)}
                            >
                                {t('otherMachines.createToken')}
                            </Button>
                        </>
                    ) : (
                        <p className="text-small text-muted-foreground">
                            {t('otherMachines.commandHidden')}
                        </p>
                    )}
                </div>
                <div className="flex flex-col gap-3 rounded-box border border-line px-3.5 py-3">
                    <div className="flex items-center gap-3">
                        <Switch
                            id={switchId}
                            checked={lan}
                            disabled={busy || bridge === null}
                            onChange={(event) => void toggle(event.target.checked)}
                        />
                        <label htmlFor={switchId} className="font-semibold">
                            {t('otherMachines.allow')}
                        </label>
                    </div>
                    <p className="flex gap-2 rounded-box border border-warn-line bg-warn-bg px-3 py-2 text-small text-warn-text">
                        <AlertTriangle aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        {t('otherMachines.warning')}
                    </p>
                </div>
            </div>
            <AddWorkerDialog
                workspaceId={workspaceId}
                open={adding}
                onOpenChange={setAdding}
                host={host}
            />
        </section>
    );
}
