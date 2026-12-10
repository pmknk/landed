import { MAX_REPOSITORY_KEY_LENGTH } from '@landed/contracts';
import { Button, Field, Input } from '@landed/design-system';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';
import { repositoryFieldError, type RepositoryForm } from '../lib/repository-form';

export interface RepositoryKeyFieldProps {
    readonly form: RepositoryForm;
    readonly canEdit: boolean;
    /** Told when the person types a key: from then on it no longer follows the folder. */
    readonly onRenamed: () => void;
}

/**
 * The repository's key as small text ("Used in steps and scripts as `web`") with "Edit", which
 * opens a small field to rename it. A refused key keeps the field open with its message.
 */
export function RepositoryKeyField({ form, canEdit, onRenamed }: RepositoryKeyFieldProps) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    const [editing, setEditing] = useState(false);
    const editButton = useRef<HTMLButtonElement>(null);
    const input = useRef<HTMLInputElement | null>(null);
    const hintId = useId();
    const key = form.watch('key');
    // "Edit" moves the focus into the key's field once.
    useEffect(() => {
        if (editing) input.current?.focus();
    }, [editing]);
    const error = repositoryFieldError(form.formState.errors, 'key');

    const close = () => {
        setEditing(false);
        requestAnimationFrame(() => editButton.current?.focus());
    };

    if ((editing || error !== undefined) && canEdit) {
        const { ref, ...field } = form.register('key', {
            setValueAs: (typed: string) => typed.toLowerCase(),
            onChange: onRenamed,
        });
        return (
            <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-end gap-2">
                    <Field label={t('repositories.key')} error={error} className="min-w-0">
                        <Input
                            type="text"
                            autoComplete="off"
                            spellCheck={false}
                            maxLength={MAX_REPOSITORY_KEY_LENGTH}
                            className="w-60 max-w-full font-mono text-mono"
                            aria-describedby={hintId}
                            ref={(element) => {
                                ref(element);
                                input.current = element;
                            }}
                            {...field}
                            onKeyDown={(event) => {
                                if (event.key !== 'Enter' && event.key !== 'Escape') return;
                                event.preventDefault();
                                if (error === undefined) close();
                            }}
                        />
                    </Field>
                    {error === undefined && (
                        <Button type="button" variant="secondary" size="sm" onClick={close}>
                            {t('repositories.keyDone')}
                        </Button>
                    )}
                </div>
                <p id={hintId} className="text-small text-muted-foreground">
                    {t('repositories.keyHint')}
                </p>
            </div>
        );
    }
    return (
        <p className="flex flex-wrap items-center gap-x-1.5 text-small text-muted-foreground">
            {key === '' ? (
                t('repositories.keyFromFolder')
            ) : (
                <span>
                    {t('repositories.keyUsedAs')}{' '}
                    <code className="font-mono text-mono-sm text-text-2">{key}</code>
                </span>
            )}
            {canEdit && key !== '' && (
                <Button
                    ref={editButton}
                    type="button"
                    variant="link"
                    size="sm"
                    className="text-small"
                    aria-label={t('repositories.keyEdit', { key })}
                    onClick={() => setEditing(true)}
                >
                    {t('repositories.keyEditShort')}
                </Button>
            )}
        </p>
    );
}
