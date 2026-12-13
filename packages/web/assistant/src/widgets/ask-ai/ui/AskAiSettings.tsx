import { Button, Popover, PopoverContent, PopoverTrigger, Switch } from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Settings2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { usePersonalChatSettings } from '../../../features/apply-suggestion';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

/** What auto-apply covers, in the popover's list. */
const SAFE_KINDS = ['labels', 'priority', 'notes', 'drafts', 'memories'] as const;

/**
 * The person's own Ask AI settings, in a popover from the dock's header: "Apply small safe
 * changes without asking" (off by default), which covers only ticket labels and priority,
 * Agent notes sections, ticket drafts and memory drafts. Everything else always needs Apply.
 */
export function AskAiSettings({ workspaceId }: { readonly workspaceId: string }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const announce = useAnnounce();
    const switchId = useId();
    const hintId = useId();
    const { query, save } = usePersonalChatSettings(workspaceId);
    const on = query.data?.autoApplySafe === true;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={t('settings.open')}>
                    <Settings2 aria-hidden="true" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="grid w-80 gap-3" aria-label={t('settings.title')}>
                <p className="text-body font-semibold">{t('settings.title')}</p>
                <div className="flex items-start gap-3">
                    <Switch
                        id={switchId}
                        checked={on}
                        disabled={query.isPending || save.isPending}
                        aria-describedby={hintId}
                        onChange={(event) => {
                            const autoApplySafe = event.currentTarget.checked;
                            void save
                                .mutateAsync({ autoApplySafe })
                                .then(() =>
                                    announce(
                                        t(
                                            autoApplySafe
                                                ? 'settings.onAnnounce'
                                                : 'settings.offAnnounce',
                                        ),
                                    ),
                                )
                                .catch(() => announce(t('settings.failed'), { snackbar: 'err' }));
                        }}
                    />
                    <label htmlFor={switchId} className="grid gap-1 text-small">
                        <span className="font-medium">{t('settings.autoApply')}</span>
                        <span id={hintId} className="text-muted-foreground">
                            {t('settings.autoApplyHint')}
                        </span>
                    </label>
                </div>
                <ul className="grid list-disc gap-0.5 ps-5 text-small text-text-2">
                    {SAFE_KINDS.map((kind) => (
                        <li key={kind}>{t(`settings.safe.${kind}`)}</li>
                    ))}
                </ul>
                <p className="text-small text-muted-foreground">{t('settings.always')}</p>
            </PopoverContent>
        </Popover>
    );
}
