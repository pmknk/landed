import {
    MAX_PROJECT_REPOSITORIES,
    nodeReposOf,
    PipelineNodeKind,
    RepoSource,
    TICKET_FOLDER,
    type AgentNode,
    type LibraryBlockNode,
    type NodeRepos,
    type PipelineNode,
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

/** A workspace repository, as a map's blocks pick it. */
export interface MapRepository {
    readonly key: string;
    readonly name: string;
}

/** The select's value for "its first repository", a script's default "Run in". */
const FIRST = '@first';

/** The node's choice, and how to set a new one (the old per-kind fields are cleared). */
function setRepos(node: PipelineNode, repos: NodeRepos): PipelineNode {
    if (node.kind === PipelineNodeKind.enum.agent) return { ...node, repos, repositories: null };
    if (node.kind === PipelineNodeKind.enum.block) return { ...node, repos };
    return node;
}

/**
 * Which repositories an agent or a script block works in: the project's defaults (a script:
 * the primary one), specific ones of the workspace, the ticket's (`@Ticket.repos`), those a
 * block upstream handed on (an `@ref` to a list of keys), or none (an empty scratch folder in
 * the ticket's folder). A flow's map is the same: "Project defaults" are the running ticket's
 * project's.
 */
export function NodeReposField({
    node,
    repositories,
    readOnly,
    onChange,
}: {
    readonly node: AgentNode | LibraryBlockNode;
    /** The workspace's repositories. */
    readonly repositories: readonly MapRepository[];
    readonly readOnly: boolean;
    readonly onChange: (update: (node: PipelineNode) => PipelineNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const headingId = useId();
    const selectId = useId();
    const hintId = useId();
    const choice = nodeReposOf(node);
    const script = node.kind === PipelineNodeKind.enum.block;
    const set = (next: NodeRepos) => onChange((one) => setRepos(one, next));
    const unknown = choice.keys.filter((key) => !repositories.some((one) => one.key === key));
    return (
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
            <h3 id={headingId} className="text-[0.8125rem] font-semibold">
                {t('inspector.repos.label')}
            </h3>
            <label htmlFor={selectId} className="sr-only">
                {t('inspector.repos.which')}
            </label>
            <Select
                value={choice.source}
                disabled={readOnly}
                onValueChange={(value) => {
                    const parsed = RepoSource.safeParse(value);
                    if (!parsed.success) return;
                    set({
                        source: parsed.data,
                        keys:
                            parsed.data === 'specific'
                                ? choice.keys.length > 0
                                    ? choice.keys
                                    : repositories.slice(0, 1).map(({ key }) => key)
                                : [],
                        ref: parsed.data === 'data' ? choice.ref : '',
                    });
                }}
            >
                <SelectTrigger id={selectId} inputSize="sm" aria-describedby={hintId}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {RepoSource.options.map((source) => (
                        <SelectItem key={source} value={source}>
                            {t(`inspector.repos.source.${source}`)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <p id={hintId} className="text-small text-muted-foreground">
                {t(
                    `inspector.repos.text.${choice.source}${script && choice.source === 'project' ? 'Script' : ''}`,
                )}
            </p>
            {choice.source === 'specific' && (
                <ul aria-label={t('inspector.repos.chosen')} className="flex flex-col gap-1">
                    {repositories.length === 0 && (
                        <li className="text-small text-muted-foreground">
                            {t('inspector.repos.noRepositories')}
                        </li>
                    )}
                    {repositories.map((repository) => (
                        <li key={repository.key}>
                            <Checkbox
                                label={
                                    <span className="font-mono">
                                        {repository.key}
                                        {repository.name.trim() !== '' &&
                                            repository.name !== repository.key && (
                                                <span className="font-sans text-muted-foreground">
                                                    {' '}
                                                    · {repository.name}
                                                </span>
                                            )}
                                    </span>
                                }
                                checked={choice.keys.includes(repository.key)}
                                disabled={
                                    readOnly ||
                                    (!choice.keys.includes(repository.key) &&
                                        choice.keys.length >= MAX_PROJECT_REPOSITORIES)
                                }
                                onChange={(event) => {
                                    const on = event.target.checked;
                                    set({
                                        ...choice,
                                        keys: on
                                            ? [...choice.keys, repository.key]
                                            : choice.keys.filter((key) => key !== repository.key),
                                    });
                                }}
                            />
                        </li>
                    ))}
                </ul>
            )}
            {choice.source === 'data' && (
                <Field label={t('inspector.repos.ref')} description={t('inspector.repos.refText')}>
                    <Input
                        inputSize="sm"
                        value={choice.ref}
                        readOnly={readOnly}
                        spellCheck={false}
                        className="font-mono"
                        placeholder="@Triage.repos"
                        onChange={(event) => set({ ...choice, ref: event.target.value })}
                    />
                </Field>
            )}
            {unknown.length > 0 && (
                <p className="text-small text-err-text">
                    {t('inspector.repos.unknown', { keys: unknown.join(', ') })}
                </p>
            )}
        </section>
    );
}

/**
 * A script block's "Run in": its first repository (the default), another of its own
 * repositories when they are picked, or the ticket's folder, the parent of every worktree.
 */
export function RunInField({
    node,
    readOnly,
    onChange,
}: {
    readonly node: LibraryBlockNode;
    readonly readOnly: boolean;
    readonly onChange: (update: (node: PipelineNode) => PipelineNode) => void;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const selectId = useId();
    const choice = nodeReposOf(node);
    const set = (repository: string | null) =>
        onChange((one) =>
            one.kind === PipelineNodeKind.enum.block ? { ...one, repository } : one,
        );
    const value = node.repository ?? FIRST;
    const keys = choice.source === 'specific' ? choice.keys.slice(1) : [];
    const listed = value === FIRST || value === TICKET_FOLDER || keys.includes(value);
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={selectId} className="text-[0.8125rem] font-semibold">
                {t('inspector.runIn.label')}
            </label>
            <Select
                value={value}
                disabled={readOnly}
                onValueChange={(picked) => set(picked === FIRST ? null : picked)}
            >
                <SelectTrigger id={selectId} inputSize="sm">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={FIRST}>
                        {choice.source === 'none'
                            ? t('inspector.runIn.scratch')
                            : t('inspector.runIn.first')}
                    </SelectItem>
                    {keys.map((key) => (
                        <SelectItem key={key} value={key}>
                            <span className="font-mono">{key}</span>
                        </SelectItem>
                    ))}
                    <SelectItem value={TICKET_FOLDER}>
                        {t('inspector.runIn.ticketFolder')}
                    </SelectItem>
                    {!listed && (
                        <SelectItem value={value}>
                            <span className="font-mono">{value}</span>
                        </SelectItem>
                    )}
                </SelectContent>
            </Select>
            <p className="text-small text-muted-foreground">{t('inspector.runIn.text')}</p>
        </div>
    );
}
