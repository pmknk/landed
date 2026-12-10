import {
    MAX_PROJECT_REPOSITORIES,
    PipelineNodeKind,
    RepositoryKey,
    TICKET_FOLDER,
    type AgentNode,
    type LibraryBlockNode,
    type PipelineNode,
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
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

/** The select's value for "the primary repository", the default. */
const PRIMARY = '@primary';
/** The select's value for "All repositories", an agent's default. */
const ALL = '@all';
const SOME = '@some';

/** The keys typed in a flow's text field: lower-case, split at commas and spaces. */
const keysOf = (text: string): string[] =>
    [
        ...new Set(
            text
                .split(/[\s,]+/)
                .map((key) => key.trim().toLowerCase())
                .filter((key) => key !== ''),
        ),
    ].slice(0, MAX_PROJECT_REPOSITORIES);

/**
 * An agent block's "Repositories": all of the project's (the default), or the ones ticked. The
 * agent starts in the primary repository (or the first one ticked) and may read and edit the
 * others. On a flow's map, which runs in any project, the keys are typed instead; a key the
 * ticket's project does not have fails the job.
 */
export function AgentRepositoriesField({
    node,
    repositories,
    readOnly,
    onChange,
}: {
    readonly node: AgentNode;
    /** The project's repositories; undefined on a flow's map. */
    readonly repositories: readonly ProjectRepository[] | undefined;
    readonly readOnly: boolean;
    readonly onChange: (update: (node: AgentNode) => AgentNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const selectId = useId();
    const [typed, setTyped] = useState((node.repositories ?? []).join(', '));
    const chosen = node.repositories;
    const set = (keys: readonly string[] | null) =>
        onChange((one) => ({ ...one, repositories: keys === null ? null : [...keys] }));

    if (repositories === undefined) {
        return (
            <Field
                label={t('inspector.repositories.label')}
                description={t('inspector.repositories.flowText')}
            >
                <Input
                    inputSize="sm"
                    value={typed}
                    readOnly={readOnly}
                    spellCheck={false}
                    className="font-mono"
                    placeholder={t('inspector.repositories.all')}
                    onChange={(event) => {
                        setTyped(event.target.value);
                        const keys = keysOf(event.target.value);
                        set(keys.length === 0 ? null : keys);
                    }}
                />
            </Field>
        );
    }
    const unknown = (chosen ?? []).filter(
        (key) => !repositories.some((repository) => repository.key === key),
    );
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h3 id={headingId} className="text-[0.8125rem] font-semibold">
                {t('inspector.repositories.label')}
            </h3>
            <label htmlFor={selectId} className="sr-only">
                {t('inspector.repositories.which')}
            </label>
            <Select
                value={chosen === null ? ALL : SOME}
                disabled={readOnly}
                onValueChange={(value) => {
                    if (value === ALL) set(null);
                    else {
                        const primary = repositories.find(({ primary: is }) => is);
                        set([primary?.key ?? repositories[0]?.key ?? ''].filter(Boolean));
                    }
                }}
            >
                <SelectTrigger id={selectId} inputSize="sm">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={ALL}>{t('inspector.repositories.all')}</SelectItem>
                    <SelectItem value={SOME}>{t('inspector.repositories.some')}</SelectItem>
                </SelectContent>
            </Select>
            {chosen !== null && (
                <ul aria-label={t('inspector.repositories.chosen')} className="flex flex-col gap-1">
                    {repositories.map((repository) => (
                        <li key={repository.key}>
                            <Checkbox
                                label={
                                    <span className="font-mono">
                                        {repository.key}
                                        {repository.primary && (
                                            <span className="font-sans text-muted-foreground">
                                                {' '}
                                                · {t('inspector.repositories.primary')}
                                            </span>
                                        )}
                                    </span>
                                }
                                checked={chosen.includes(repository.key)}
                                disabled={
                                    readOnly ||
                                    (chosen.length === 1 && chosen[0] === repository.key)
                                }
                                onChange={(event) => {
                                    const on = event.target.checked;
                                    set(
                                        repositories
                                            .map(({ key }) => key)
                                            .filter((key) =>
                                                key === repository.key ? on : chosen.includes(key),
                                            ),
                                    );
                                }}
                            />
                        </li>
                    ))}
                </ul>
            )}
            {unknown.length > 0 && (
                <p className="text-small text-err-text">
                    {t('inspector.repositories.unknown', { keys: unknown.join(', ') })}
                </p>
            )}
            <p className="text-small text-muted-foreground">{t('inspector.repositories.text')}</p>
        </section>
    );
}

/**
 * A script block's "Run in repository": the primary repository (the default), another of the
 * project's, or the ticket's folder, the parent of every repository. On a flow's map, which
 * runs in any project, a key is typed instead.
 */
export function RunInRepositoryField({
    node,
    repositories,
    readOnly,
    onChange,
}: {
    readonly node: LibraryBlockNode;
    /** The project's repositories; undefined on a flow's map. */
    readonly repositories: readonly ProjectRepository[] | undefined;
    readonly readOnly: boolean;
    readonly onChange: (update: (node: PipelineNode) => PipelineNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const selectId = useId();
    const otherId = useId();
    const set = (repository: string | null) =>
        onChange((one) =>
            one.kind === PipelineNodeKind.enum.block ? { ...one, repository } : one,
        );
    const value = node.repository ?? PRIMARY;
    const known =
        repositories === undefined ||
        value === PRIMARY ||
        value === TICKET_FOLDER ||
        repositories.some(({ key }) => key === value);
    const typedKey =
        node.repository !== null && node.repository !== TICKET_FOLDER ? node.repository : '';
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={selectId} className="text-[0.8125rem] font-semibold">
                {t('inspector.runIn.label')}
            </label>
            <Select
                value={repositories === undefined && typedKey !== '' ? SOME : value}
                disabled={readOnly}
                onValueChange={(picked) =>
                    set(picked === PRIMARY ? null : picked === SOME ? 'main' : picked)
                }
            >
                <SelectTrigger id={selectId} inputSize="sm" aria-invalid={!known}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={PRIMARY}>{t('inspector.runIn.primary')}</SelectItem>
                    {(repositories ?? [])
                        .filter(({ primary }) => !primary)
                        .map((repository) => (
                            <SelectItem key={repository.key} value={repository.key}>
                                <span className="font-mono">{repository.key}</span>
                            </SelectItem>
                        ))}
                    <SelectItem value={TICKET_FOLDER}>
                        {t('inspector.runIn.ticketFolder')}
                    </SelectItem>
                    {repositories === undefined && (
                        <SelectItem value={SOME}>{t('inspector.runIn.other')}</SelectItem>
                    )}
                    {!known && (
                        <SelectItem value={value}>
                            <span className="font-mono">{value}</span>
                        </SelectItem>
                    )}
                </SelectContent>
            </Select>
            {repositories === undefined && typedKey !== '' && (
                <Field label={t('inspector.runIn.key')} id={otherId}>
                    <Input
                        inputSize="sm"
                        value={typedKey}
                        readOnly={readOnly}
                        spellCheck={false}
                        className="font-mono"
                        onChange={(event) => {
                            const key = event.target.value.trim().toLowerCase();
                            if (key === '' || RepositoryKey.safeParse(key).success)
                                set(key || null);
                        }}
                    />
                </Field>
            )}
            {!known && (
                <p className="text-small text-err-text">
                    {t('inspector.repositories.unknown', { keys: value })}
                </p>
            )}
            <p className="text-small text-muted-foreground">
                {repositories === undefined
                    ? t('inspector.runIn.flowText')
                    : t('inspector.runIn.text')}
            </p>
        </div>
    );
}
