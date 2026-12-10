import {
    MAX_PR_TITLE_LENGTH,
    PushRepositories,
    type PushNode,
    type ProjectRepository,
} from '@landed/contracts';
import {
    Checkbox,
    Field,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { TEXTAREA } from './text-styles';

/** A secret's name as typed: upper case, digits and `_`. */
export const secretNameOf = (text: string): string =>
    text
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_')
        .slice(0, 64);

/**
 * A Push & PR block's settings: which repositories, the remote, whether it opens a pull request
 * (as a draft), the pull request's title and body, and the worker secret with a GitHub token
 * for when `gh` is not signed in. It pushes the ticket's branch only, never forced.
 */
export function PushSettings({
    node,
    repositories,
    readOnly,
    onChange,
}: {
    readonly node: PushNode;
    readonly repositories: readonly ProjectRepository[] | undefined;
    readonly readOnly: boolean;
    readonly onChange: (update: (node: PushNode) => PushNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const reposId = useId();
    const pickedId = useId();
    const set = (change: Partial<PushNode>) => onChange((one) => ({ ...one, ...change }));
    return (
        <>
            <p className="text-small text-muted-foreground">{t('inspector.push.text')}</p>
            <section className="flex flex-col gap-2" aria-labelledby={reposId}>
                <h3 id={reposId} className="text-[0.8125rem] font-semibold">
                    {t('inspector.push.repositories')}
                </h3>
                <Select
                    value={node.repositories}
                    disabled={readOnly}
                    onValueChange={(value) => {
                        const parsed = PushRepositories.safeParse(value);
                        if (!parsed.success) return;
                        set({
                            repositories: parsed.data,
                            repositoryKeys:
                                parsed.data === 'picked' && node.repositoryKeys.length === 0
                                    ? (repositories ?? [])
                                          .filter(({ primary }) => primary)
                                          .map(({ key }) => key)
                                    : node.repositoryKeys,
                        });
                    }}
                >
                    <SelectTrigger inputSize="sm" aria-label={t('inspector.push.repositories')}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {PushRepositories.options.map((value) => (
                            <SelectItem key={value} value={value}>
                                {t(`inspector.push.repositoriesOption.${value}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {node.repositories === 'picked' && (
                    <fieldset aria-labelledby={pickedId} className="flex flex-col gap-1.5">
                        <legend id={pickedId} className="sr-only">
                            {t('inspector.push.picked')}
                        </legend>
                        {(repositories ?? []).map(({ key, name }) => (
                            <Checkbox
                                key={key}
                                label={name.trim() === '' ? key : `${name} (${key})`}
                                checked={node.repositoryKeys.includes(key)}
                                disabled={readOnly}
                                onChange={(event) => {
                                    const checked = event.target.checked;
                                    onChange((one) => ({
                                        ...one,
                                        repositoryKeys: checked
                                            ? [...new Set([...one.repositoryKeys, key])]
                                            : one.repositoryKeys.filter((other) => other !== key),
                                    }));
                                }}
                            />
                        ))}
                    </fieldset>
                )}
            </section>
            <Field label={t('inspector.push.remote')} description={t('inspector.push.remoteText')}>
                <Input
                    inputSize="sm"
                    value={node.remote}
                    maxLength={100}
                    spellCheck={false}
                    readOnly={readOnly}
                    className="font-mono"
                    onChange={(event) => set({ remote: event.target.value.trim() })}
                />
            </Field>
            <div className="flex flex-col gap-1.5">
                <Checkbox
                    label={t('inspector.push.openPr')}
                    checked={node.openPr}
                    disabled={readOnly}
                    onChange={(event) => set({ openPr: event.target.checked })}
                />
                <Checkbox
                    label={t('inspector.push.draft')}
                    checked={node.draft}
                    disabled={readOnly || !node.openPr}
                    onChange={(event) => set({ draft: event.target.checked })}
                />
            </div>
            {node.openPr && (
                <>
                    <Field
                        label={t('inspector.push.prTitle')}
                        description={t('inspector.push.prBase')}
                    >
                        <Input
                            inputSize="sm"
                            value={node.prTitle}
                            maxLength={MAX_PR_TITLE_LENGTH}
                            readOnly={readOnly}
                            onChange={(event) => set({ prTitle: event.target.value })}
                        />
                    </Field>
                    <Field label={t('inspector.push.prBody')} description={t('inspector.refsText')}>
                        <textarea
                            rows={4}
                            value={node.prBody}
                            readOnly={readOnly}
                            className={TEXTAREA}
                            onChange={(event) => set({ prBody: event.target.value })}
                        />
                    </Field>
                    <Field
                        label={t('inspector.push.tokenSecret')}
                        description={t('inspector.push.tokenSecretText')}
                    >
                        <Input
                            inputSize="sm"
                            value={node.tokenSecret}
                            maxLength={64}
                            spellCheck={false}
                            readOnly={readOnly}
                            className="font-mono"
                            onChange={(event) =>
                                set({ tokenSecret: secretNameOf(event.target.value) })
                            }
                        />
                    </Field>
                </>
            )}
        </>
    );
}
