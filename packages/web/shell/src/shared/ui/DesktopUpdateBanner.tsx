import type { DesktopUpdateState } from '@landed/contracts';
import { Button } from '@landed/design-system';
import { Download, RotateCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { COMMON_NAMESPACE } from '../i18n/common-messages';
import { desktopBridge } from '../lib/desktop/desktop-bridge';

export interface DesktopUpdateBannerProps {
    /** A downloaded update (`ready`) or a newer release for a build that cannot update itself. */
    readonly update: DesktopUpdateState;
    /** "Later": the banner hides until the next launch. */
    readonly onLater: () => void;
}

/**
 * Landed Desktop only, over every page: "Landed x.y.z is ready — Restart to update" once an
 * update downloaded, or, for a build that cannot update itself (AppImage, the Windows zip),
 * "Landed x.y.z is out" with Download, which opens its release. One line, 44px.
 */
export function DesktopUpdateBanner({ update, onLater }: DesktopUpdateBannerProps) {
    const { t } = useTranslation(COMMON_NAMESPACE);
    const bridge = desktopBridge();
    if (bridge === null || (update.state !== 'ready' && update.state !== 'manual')) return null;
    const ready = update.state === 'ready';
    return (
        <div
            role="status"
            className="flex h-11 items-center gap-3 overflow-hidden border-b border-info-line bg-info-bg px-4 text-info-text"
        >
            <Download aria-hidden="true" className="size-4 shrink-0" />
            <p className="min-w-0 flex-1 truncate">
                <span className="font-semibold">
                    {t(ready ? 'desktop.update.ready' : 'desktop.update.available', {
                        version: update.version,
                    })}
                </span>{' '}
                {t(ready ? 'desktop.update.readyText' : 'desktop.update.availableText')}
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={onLater}>
                {t('desktop.update.later')}
            </Button>
            {ready ? (
                <Button type="button" size="sm" onClick={() => void bridge.updates.restart()}>
                    <RotateCw aria-hidden="true" />
                    {t('desktop.update.restart')}
                </Button>
            ) : (
                <Button type="button" size="sm" onClick={() => void bridge.updates.openRelease()}>
                    {t('desktop.update.download')}
                </Button>
            )}
        </div>
    );
}
