import { useQuery } from '@tanstack/react-query';
import { ChatSettings, MAX_CHAT_MAX_BUDGET_USD, MAX_CHAT_MAX_TURNS, Role } from '@landed/contracts';
import {
    Button,
    Field,
    Input,
    SettingsSection,
    SettingsSectionBody,
    SettingsSectionFooter,
    Spinner,
} from '@landed/design-system';
import { ApiError, useAnnounce, useApiClient } from '@landed/web-shell';
import { Check } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { chatQueries } from '../../../entities/chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { useUpdateChatSettings } from '../api/update-chat-settings.mutation';

/** The roles that may change the limits; the API checks it too. */
const SETTING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

const FORBIDDEN = 403;

export interface ChatSettingsSectionProps {
    readonly workspaceId: string;
    /** The person's role: only an Owner or an Admin may change the limits. */
    readonly role: Role | undefined;
}

/**
 * Settings › Ask AI: how many turns one message may take and what it may spend. An Owner or
 * an Admin changes them; a Member sees them read-only and why.
 */
export function ChatSettingsSection({ workspaceId, role }: ChatSettingsSectionProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const query = useQuery(chatQueries.settings(api, workspaceId));
    return (
        <SettingsSection title={t('settings.title')} description={t('settings.description')}>
            {query.data === undefined ? (
                <SettingsSectionBody>
                    {query.isError ? (
                        <p role="alert" className="text-small text-err-text">
                            {t('settings.notLoaded')}
                        </p>
                    ) : (
                        <p className="flex items-center gap-2 text-small text-muted-foreground">
                            <Spinner className="size-3.5" />
                            {t('settings.loading')}
                        </p>
                    )}
                </SettingsSectionBody>
            ) : (
                <ChatSettingsForm
                    key={`${query.data.maxTurns}-${query.data.maxBudgetUsd}`}
                    workspaceId={workspaceId}
                    settings={query.data}
                    mayChange={role !== undefined && SETTING_ROLES.includes(role)}
                />
            )}
        </SettingsSection>
    );
}

type Failure = 'invalid' | 'notAllowed' | 'notSaved';

function ChatSettingsForm({
    workspaceId,
    settings,
    mayChange,
}: {
    readonly workspaceId: string;
    readonly settings: ChatSettings;
    readonly mayChange: boolean;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const announce = useAnnounce();
    const update = useUpdateChatSettings(workspaceId);
    const [maxTurns, setMaxTurns] = useState(String(settings.maxTurns));
    const [maxBudget, setMaxBudget] = useState(settings.maxBudgetUsd.toFixed(2));
    const [failure, setFailure] = useState<Failure | null>(null);
    const [saved, setSaved] = useState(false);

    async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        setFailure(null);
        setSaved(false);
        const parsed = ChatSettings.safeParse({
            maxTurns: Number(maxTurns),
            maxBudgetUsd: Math.round(Number(maxBudget) * 100) / 100,
        });
        if (!parsed.success || maxTurns.trim() === '' || maxBudget.trim() === '') {
            setFailure('invalid');
            return;
        }
        try {
            await update.mutateAsync(parsed.data);
            setSaved(true);
            announce(t('settings.saved'), { snackbar: 'ok' });
        } catch (error) {
            setFailure(
                error instanceof ApiError && error.status === FORBIDDEN ? 'notAllowed' : 'notSaved',
            );
        }
    }

    const edited = () => {
        setSaved(false);
        setFailure(null);
    };

    return (
        <form noValidate onSubmit={(event) => void submit(event)} aria-label={t('settings.title')}>
            <SettingsSectionBody>
                <div className="grid gap-4 min-[40rem]:grid-cols-2">
                    <Field
                        label={t('settings.maxTurns')}
                        description={t('settings.maxTurnsHint', { max: MAX_CHAT_MAX_TURNS })}
                        error={failure === 'invalid' ? t('settings.invalid') : undefined}
                    >
                        <Input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={MAX_CHAT_MAX_TURNS}
                            step={1}
                            readOnly={!mayChange}
                            className="max-w-40"
                            value={maxTurns}
                            onChange={(event) => {
                                setMaxTurns(event.target.value);
                                edited();
                            }}
                        />
                    </Field>
                    <Field
                        label={t('settings.maxBudget')}
                        description={t('settings.maxBudgetHint', { max: MAX_CHAT_MAX_BUDGET_USD })}
                    >
                        <Input
                            type="number"
                            inputMode="decimal"
                            min={0.01}
                            max={MAX_CHAT_MAX_BUDGET_USD}
                            step={0.01}
                            readOnly={!mayChange}
                            className="max-w-40"
                            value={maxBudget}
                            onChange={(event) => {
                                setMaxBudget(event.target.value);
                                edited();
                            }}
                        />
                    </Field>
                </div>
                {!mayChange && (
                    <p className="mt-3 text-small text-muted-foreground">
                        {t('settings.readOnly')}
                    </p>
                )}
            </SettingsSectionBody>
            {mayChange && (
                <SettingsSectionFooter>
                    {failure !== null && failure !== 'invalid' && (
                        <span role="alert" className="me-auto text-small text-err-text">
                            {t(`settings.${failure}`)}
                        </span>
                    )}
                    {saved && (
                        <span className="inline-flex items-center gap-1.5 text-small text-ok-text">
                            <Check
                                aria-hidden="true"
                                className="size-[0.8125rem]"
                                strokeWidth={3}
                            />
                            {t('settings.saved')}
                        </span>
                    )}
                    <Button
                        type="submit"
                        loading={update.isPending}
                        loadingLabel={t('settings.saving')}
                    >
                        {t('settings.save')}
                    </Button>
                </SettingsSectionFooter>
            )}
        </form>
    );
}
