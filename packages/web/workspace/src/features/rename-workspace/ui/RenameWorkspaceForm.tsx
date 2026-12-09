import { Role } from '@landed/contracts';
import {
    Button,
    Field,
    Input,
    SettingsSection,
    SettingsSectionBody,
    SettingsSectionFooter,
} from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Check } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKSPACE_NAMESPACE } from '../../../shared/i18n/workspace-messages';
import { useRenameWorkspace } from '../api/rename-workspace.mutation';
import { useRenameWorkspaceForm, workspaceNameMessage } from '../model/rename-workspace.form';

/** The roles that may rename a workspace; the API checks it too. */
const RENAMING_ROLES: readonly Role[] = [Role.enum.Owner, Role.enum.Admin];

const FORBIDDEN = 403;

export interface RenameWorkspaceFormProps {
    readonly workspaceId: string;
    /** The workspace's name as the session has it. */
    readonly name: string;
    /** The user's role in it: only an Owner or an Admin may rename. */
    readonly role: Role | undefined;
}

/** Why the last save failed, if it did. */
type Failure = 'not-allowed' | 'not-saved';

/**
 * Settings › General: the workspace's name in a settings section, with "Save changes" for an
 * Owner or Admin. The name is checked with the shared schema before it is sent; a refusal marks
 * the field, which takes focus. While saving the button shows its loading state; once saved,
 * "Saved" shows beside it, the snackbar says "Workspace renamed" and the session is read again,
 * so the sidebar shows the new name. A Member sees the name read-only and why.
 */
export function RenameWorkspaceForm({ workspaceId, name, role }: RenameWorkspaceFormProps) {
    const { t } = useTranslation(WORKSPACE_NAMESPACE);
    const announce = useAnnounce();
    const rename = useRenameWorkspace(workspaceId);
    const form = useRenameWorkspaceForm(name);
    const [failure, setFailure] = useState<Failure | null>(null);
    const [saved, setSaved] = useState(false);
    const mayRename = role !== undefined && RENAMING_ROLES.includes(role);

    const saveIfValid = form.handleSubmit(async (values) => {
        if (rename.isPending) return;
        try {
            const renamed = await rename.mutateAsync(values);
            form.reset({ name: renamed.workspace.name });
            setSaved(true);
            announce(t('settings.renamed'), { snackbar: 'ok' });
        } catch (error) {
            setFailure(
                error instanceof ApiError && error.status === FORBIDDEN
                    ? 'not-allowed'
                    : 'not-saved',
            );
        }
    });

    function submit(event: FormEvent<HTMLFormElement>): void {
        setFailure(null);
        setSaved(false);
        void saveIfValid(event);
    }

    const nameCode = form.formState.errors.name?.type;

    return (
        <SettingsSection
            title={t('settings.general')}
            description={t('settings.generalDescription')}
        >
            <form noValidate onSubmit={submit} aria-label={t('settings.formLabel')}>
                <SettingsSectionBody>
                    <Field
                        label={t('settings.name')}
                        description={mayRename ? t('settings.nameHint') : t('settings.readOnly')}
                        error={nameCode ? workspaceNameMessage(String(nameCode)) : undefined}
                    >
                        <Input
                            type="text"
                            autoComplete="organization"
                            readOnly={!mayRename}
                            className="max-w-[26rem]"
                            {...form.register('name', {
                                onChange: () => {
                                    setSaved(false);
                                    setFailure(null);
                                },
                            })}
                        />
                    </Field>
                </SettingsSectionBody>
                {mayRename && (
                    <SettingsSectionFooter>
                        {failure && (
                            <span role="alert" className="me-auto text-small text-err-text">
                                {t(
                                    failure === 'not-allowed'
                                        ? 'settings.notAllowed'
                                        : 'settings.notSaved',
                                )}
                            </span>
                        )}
                        {saved && (
                            <span className="m-scale inline-flex items-center gap-1.5 text-small text-ok-text">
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
                            loading={rename.isPending}
                            loadingLabel={t('settings.saving')}
                        >
                            {t('settings.save')}
                        </Button>
                    </SettingsSectionFooter>
                )}
            </form>
        </SettingsSection>
    );
}
