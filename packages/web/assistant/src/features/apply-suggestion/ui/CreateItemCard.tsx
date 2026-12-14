import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    AgentModel,
    AgentName,
    MAX_AGENT_INSTRUCTIONS_LENGTH,
    MAX_CHAT_SKILL_DESCRIPTION_LENGTH,
    MAX_SKILL_TEXT_LENGTH,
    SkillFolderName,
    type ChatAppliedResult,
    type ChatItemPlace,
    type ChatSuggestion,
    type Role,
    type Skill,
    type SkillRef,
} from '@landed/contracts';
import {
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Spinner,
} from '@landed/design-system';
import {
    RepoPicker,
    agentQueries,
    skillQueries,
    useRepositoryName,
    type RepoPlace,
} from '@landed/web-library';
import { TranslatedMarkdownEditor, useAnnounce, useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { BookOpen, Bot, ExternalLink, FileText, Pencil, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { createAgent, createSkill, type ItemTarget } from '../api/create-item';
import { useApplyWithResult } from '../api/apply-suggestion';
import type { ChainRef, ChainStep } from '../model/chain';
import { agentFileNameOf, agentPathOf, ItemPlace, skillPathOf } from '../model/create-item';
import { canEditLibrary } from '../model/roles';
import { Diff } from './Diff';
import { SuggestionShell } from './SuggestionShell';

type SkillSuggestion = Extract<ChatSuggestion, { kind: 'createSkill' }>;
type AgentSuggestion = Extract<ChatSuggestion, { kind: 'createAgent' }>;

export interface CreateItemCardProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly suggestion: SkillSuggestion | AgentSuggestion;
    readonly role: Role | undefined;
    readonly step: ChainStep | undefined;
}

/** The places in the order the control shows them. */
const PLACES: readonly ChatItemPlace[] = [
    ItemPlace.Landed,
    ItemPlace.Repository,
    ItemPlace.Machine,
];

/** One of an agent's skills as the card shows and makes it. */
interface AgentSkill {
    /** What Claude named: a skill's id, folder or name, or a step's ref. */
    readonly key: string;
    readonly label: string;
    /** Where it is: Landed, a step of this answer (not made yet), or a folder by name only. */
    readonly source: 'landed' | 'step' | 'folder';
    readonly step: number | null;
    /** A Landed agent's reference to it; null when a Landed agent cannot use it. */
    readonly ref: SkillRef | null;
    /** Its folder, for an agent file. */
    readonly folder: string;
}

/** An agent's skills as Claude named them, matched with Landed's skills and the chain's steps. */
function agentSkillsOf(
    names: readonly string[],
    skills: readonly Skill[],
    uses: readonly ChainRef[],
): AgentSkill[] {
    return names.map((key) => {
        const made = uses.find(({ ref }) => ref === key);
        if (made !== undefined) {
            const result = made.result;
            const folder = result?.name ?? made.name;
            const ref: SkillRef | null =
                result === null
                    ? null
                    : result.place === ItemPlace.Landed && result.itemId !== null
                      ? { kind: 'landed', skillId: result.itemId }
                      : result.place === ItemPlace.Repository && result.repositoryId !== null
                        ? { kind: 'repo', repositoryId: result.repositoryId, folder }
                        : null;
            return { key, label: made.name, source: 'step', step: made.step, ref, folder };
        }
        const landed = skills.find(
            ({ id, folderName, name }) => id === key || folderName === key || name === key,
        );
        if (landed !== undefined) {
            return {
                key,
                label: landed.folderName,
                source: 'landed',
                step: null,
                ref: { kind: 'landed', skillId: landed.id },
                folder: landed.folderName,
            };
        }
        return { key, label: key, source: 'folder', step: null, ref: null, folder: key };
    });
}

/**
 * A new skill or agent Claude suggested: where it goes (Landed, a repository through its Landed
 * branch and a pull request, or a worker's machine), the path it gets, its name, when to use
 * it and its text — all editable — and "Create", "Edit first" (Landed: makes it and opens its
 * editor; elsewhere: a larger editor here) and "Dismiss". Done, it says where it was made with
 * a link to it and to its pull request.
 */
export function CreateItemCard({
    workspaceId,
    conversationId,
    suggestion,
    role,
    step,
}: CreateItemCardProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const navigate = useNavigate();
    const titleId = useId();
    const isSkill = suggestion.kind === 'createSkill';
    const [place, setPlace] = useState<ChatItemPlace>(suggestion.place);
    const [repo, setRepo] = useState<RepoPlace>({
        repositoryId: suggestion.repositoryId,
        workerId: null,
    });
    const [machineWorker, setMachineWorker] = useState<string | null>(suggestion.workerId);
    const [name, setName] = useState(suggestion.name);
    const [description, setDescription] = useState(suggestion.description);
    const [text, setText] = useState(isSkill ? suggestion.body : suggestion.instructions);
    const [model, setModel] = useState<AgentModel>(isSkill ? 'sonnet' : suggestion.model);
    const [skillNames, setSkillNames] = useState<readonly string[]>(
        isSkill ? [] : suggestion.skills,
    );
    const [editing, setEditing] = useState(false);
    const [status, setStatus] = useState<string | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    /** A file there already: Create asks once more before it overwrites it. */
    const [confirmingReplace, setConfirmingReplace] = useState(false);
    const replaces =
        place === suggestion.place && place !== ItemPlace.Landed
            ? (suggestion.meta?.confirm ?? null)
            : null;
    const replacedCode = replaces === null ? null : (suggestion.meta?.preview?.code ?? null);

    const workers = useQuery({ ...workerQueries.list(api, workspaceId), refetchInterval: 10_000 });
    const skills = useQuery({ ...skillQueries.list(api, workspaceId), enabled: !isSkill });
    const agentSkills = useMemo(
        () => agentSkillsOf(skillNames, skills.data?.skills ?? [], step?.uses ?? []),
        [skillNames, skills.data, step],
    );

    const online = (workers.data?.workers ?? []).filter(isOnline);
    const pickedMachine = online.find(({ id }) => id === machineWorker) ?? online[0] ?? undefined;
    const target: ItemTarget = {
        place,
        repositoryId: place === ItemPlace.Repository ? repo.repositoryId : null,
        workerId:
            place === ItemPlace.Repository
                ? repo.workerId
                : place === ItemPlace.Machine
                  ? (pickedMachine?.id ?? null)
                  : null,
    };
    const path = isSkill ? skillPathOf(place, name) : agentPathOf(place, name);
    const nameValid = isSkill
        ? SkillFolderName.safeParse(name).success
        : AgentName.safeParse(name).success;
    const placeReady =
        place === ItemPlace.Landed ||
        (place === ItemPlace.Repository &&
            target.repositoryId !== null &&
            target.workerId !== null) ||
        (place === ItemPlace.Machine &&
            pickedMachine !== undefined &&
            pickedMachine.showGlobalSkills);
    const blocked = (step?.needs.length ?? 0) > 0;

    const apply = useApplyWithResult({
        workspaceId,
        conversationId,
        suggestionId: suggestion.id,
        itemKeys: [
            isSkill
                ? skillQueries.list(api, workspaceId).queryKey
                : agentQueries.list(api, workspaceId).queryKey,
        ],
        run: (client) => {
            const texts = {
                title: t(
                    isSkill ? 'suggestion.create.commitSkill' : 'suggestion.create.commitAgent',
                    {
                        name: isSkill ? name : agentFileNameOf(name),
                    },
                ),
                body: t('suggestion.create.prBody'),
            };
            return isSkill
                ? createSkill(
                      client,
                      workspaceId,
                      target,
                      { folder: name, description, body: text },
                      texts,
                      setStatus,
                  )
                : createAgent(
                      client,
                      workspaceId,
                      target,
                      {
                          name,
                          description,
                          model,
                          skillRefs: agentSkills.flatMap(({ ref }) => (ref === null ? [] : [ref])),
                          skillFolders: agentSkills.map(({ folder }) => folder),
                          instructions: text,
                      },
                      texts,
                      setStatus,
                  );
        },
    });

    const onCreate = async (openEditor: boolean): Promise<void> => {
        if (replaces !== null && !confirmingReplace) {
            setConfirmingReplace(true);
            return;
        }
        setConfirmingReplace(false);
        setFailure(null);
        try {
            const result = await apply.mutateAsync();
            setEditing(false);
            announce(t('suggestion.create.created', { name }), { snackbar: 'ok' });
            if (openEditor && result.itemId !== null) {
                void navigate(
                    isSkill
                        ? { to: '/skills/$skillId', params: { skillId: result.itemId } }
                        : { to: '/agents/$agentId', params: { agentId: result.itemId } },
                );
            }
        } catch (error) {
            setFailure(
                error instanceof Error && error.message !== ''
                    ? error.message
                    : t('suggestion.failure.failed'),
            );
        } finally {
            setStatus(null);
        }
    };

    const done = suggestion.applied && suggestion.result !== null;
    const canEdit = canEditLibrary(role);
    const disabled = !canEdit || blocked || !nameValid || !placeReady || apply.isPending;

    const fields = (large: boolean) => (
        <div className="grid gap-3">
            <Field
                label={t(isSkill ? 'suggestion.create.skillName' : 'suggestion.create.agentName')}
                error={
                    nameValid
                        ? undefined
                        : t(
                              isSkill
                                  ? 'suggestion.create.skillNameInvalid'
                                  : 'suggestion.create.agentNameInvalid',
                          )
                }
            >
                <Input value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field
                label={t(isSkill ? 'suggestion.create.whenToUse' : 'suggestion.create.description')}
            >
                <Input
                    value={description}
                    maxLength={MAX_CHAT_SKILL_DESCRIPTION_LENGTH}
                    onChange={(event) => setDescription(event.target.value)}
                />
            </Field>
            {!isSkill && (
                <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                    <Field label={t('suggestion.create.model')}>
                        <ModelSelect value={model} onChange={setModel} />
                    </Field>
                    <AgentSkillChips
                        skills={agentSkills}
                        place={place}
                        onRemove={(key) => setSkillNames((now) => now.filter((one) => one !== key))}
                    />
                </div>
            )}
            <Field
                label={t(isSkill ? 'suggestion.create.skillMd' : 'suggestion.create.instructions')}
            >
                <TranslatedMarkdownEditor
                    fieldLabel={t(
                        isSkill ? 'suggestion.create.skillMd' : 'suggestion.create.instructions',
                    )}
                    value={text}
                    onValueChange={setText}
                    kind={isSkill ? 'ask-ai-skill-body' : 'ask-ai-agent-instructions'}
                    maxLength={isSkill ? MAX_SKILL_TEXT_LENGTH : MAX_AGENT_INSTRUCTIONS_LENGTH}
                    textareaClassName={large ? 'min-h-[24rem]' : 'min-h-32 max-h-64'}
                />
            </Field>
        </div>
    );

    const createButton = (
        <Button
            size="sm"
            onClick={() => void onCreate(false)}
            disabled={disabled}
            aria-describedby={titleId}
        >
            {apply.isPending && <Spinner className="size-3.5" />}
            {confirmingReplace
                ? t('suggestion.create.replaceConfirm')
                : t(isSkill ? 'suggestion.create.createSkill' : 'suggestion.create.createAgent')}
        </Button>
    );

    return (
        <SuggestionShell
            workspaceId={workspaceId}
            conversationId={conversationId}
            suggestion={suggestion}
            titleId={titleId}
            icon={isSkill ? <BookOpen aria-hidden="true" /> : <Bot aria-hidden="true" />}
            step={step}
            done={done}
            footer={
                canEdit ? (
                    <>
                        {status !== null && (
                            <span className="flex items-center gap-1.5 text-muted-foreground">
                                <Spinner className="size-3.5" />
                                {status}
                            </span>
                        )}
                        <Button
                            size="sm"
                            variant="secondary"
                            disabled={
                                blocked ||
                                apply.isPending ||
                                (place === ItemPlace.Landed && (!nameValid || !placeReady))
                            }
                            onClick={() => {
                                if (place === ItemPlace.Landed) void onCreate(true);
                                else setEditing(true);
                            }}
                        >
                            <Pencil aria-hidden="true" />
                            {t('suggestion.create.editFirst')}
                        </Button>
                        {createButton}
                    </>
                ) : (
                    <span className="text-muted-foreground">
                        {t('suggestion.readOnly.libraryRole')}
                    </span>
                )
            }
        >
            {done && suggestion.result !== null ? (
                <CreatedLine
                    workspaceId={workspaceId}
                    kind={suggestion.kind}
                    result={suggestion.result}
                />
            ) : (
                <>
                    <SegmentedControl
                        legend={t('suggestion.create.place')}
                        legendHidden
                        value={place}
                        onValueChange={(value) => setPlace(value as ChatItemPlace)}
                        options={PLACES.map((value) => ({
                            value,
                            label: t(`suggestion.create.places.${value}`),
                        }))}
                    />
                    {place === ItemPlace.Repository && (
                        <RepoPicker workspaceId={workspaceId} value={repo} onChange={setRepo} />
                    )}
                    {place === ItemPlace.Machine && (
                        <MachinePicker
                            workers={online}
                            value={pickedMachine?.id ?? null}
                            onChange={setMachineWorker}
                        />
                    )}
                    <p className="flex min-w-0 items-center gap-1.5 rounded-sm bg-muted-bg px-2 py-1 font-mono text-mono-sm text-text-2">
                        <FileText aria-hidden="true" className="size-3.5 shrink-0" />
                        <span className="sr-only">{t('suggestion.create.path')}</span>
                        <span className="min-w-0 truncate">
                            {path ??
                                t(
                                    isSkill
                                        ? 'suggestion.create.landedSkillPath'
                                        : 'suggestion.create.landedAgentPath',
                                )}
                        </span>
                    </p>
                    {replaces !== null && (
                        <div
                            role="note"
                            className="grid gap-1.5 rounded-sm bg-warn-bg px-2 py-1.5 text-warn-text"
                        >
                            <p className="font-semibold">{replaces}</p>
                            {replacedCode?.before != null && (
                                <Diff before={replacedCode.before} after={replacedCode.text} />
                            )}
                        </div>
                    )}
                    {fields(false)}
                    {failure !== null && (
                        <p role="alert" className="text-err-text">
                            {failure}
                        </p>
                    )}
                    <Dialog open={editing} onOpenChange={setEditing}>
                        <DialogContent
                            className="max-w-3xl"
                            closeLabel={t('suggestion.create.close')}
                        >
                            <DialogHeader>
                                <DialogTitle>
                                    {t(
                                        isSkill
                                            ? 'suggestion.create.editSkillTitle'
                                            : 'suggestion.create.editAgentTitle',
                                        { name },
                                    )}
                                </DialogTitle>
                                <DialogDescription>{path}</DialogDescription>
                            </DialogHeader>
                            <DialogBody>{fields(true)}</DialogBody>
                            <DialogFooter>
                                <Button variant="ghost" onClick={() => setEditing(false)}>
                                    {t('suggestion.create.cancel')}
                                </Button>
                                {createButton}
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                </>
            )}
        </SuggestionShell>
    );
}

/** The model of a new agent. */
function ModelSelect({
    value,
    onChange,
}: {
    readonly value: AgentModel;
    readonly onChange: (model: AgentModel) => void;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <Select value={value} onValueChange={(model) => onChange(AgentModel.parse(model))}>
            <SelectTrigger>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {AgentModel.options.map((model) => (
                    <SelectItem key={model} value={model}>
                        {t(`suggestion.create.models.${model}`)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** A new agent's skills as chips: where each one is, removable. */
function AgentSkillChips({
    skills,
    place,
    onRemove,
}: {
    readonly skills: readonly AgentSkill[];
    readonly place: ChatItemPlace;
    readonly onRemove: (key: string) => void;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const labelId = useId();
    return (
        <div className="grid content-start gap-1.5">
            <span id={labelId} className="text-label">
                {t('suggestion.create.skills')}
            </span>
            {skills.length === 0 ? (
                <p className="text-muted-foreground">{t('suggestion.create.noSkills')}</p>
            ) : (
                <ul aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
                    {skills.map((skill) => {
                        const unusable =
                            place === ItemPlace.Landed &&
                            skill.ref === null &&
                            skill.source !== 'step';
                        return (
                            <li
                                key={skill.key}
                                className={`inline-flex items-center gap-1 rounded-full border py-0.5 ps-2 pe-0.5 text-small ${
                                    skill.source === 'step'
                                        ? 'border-dashed border-ok-text bg-ok-bg text-ok-text'
                                        : unusable
                                          ? 'border-warn-text bg-warn-bg text-warn-text'
                                          : 'border-line-2 bg-raised text-foreground'
                                }`}
                            >
                                <BookOpen aria-hidden="true" className="size-3" />
                                {skill.label}
                                {skill.source === 'step' && skill.step !== null && (
                                    <span className="text-[0.6875rem]">
                                        {t('suggestion.create.fromStep', { step: skill.step })}
                                    </span>
                                )}
                                {unusable && (
                                    <span className="text-[0.6875rem]">
                                        {t('suggestion.create.notInLanded')}
                                    </span>
                                )}
                                <button
                                    type="button"
                                    className="grid size-5 place-items-center rounded-full hover:bg-muted-bg"
                                    aria-label={t('suggestion.create.removeSkill', {
                                        name: skill.label,
                                    })}
                                    onClick={() => onRemove(skill.key)}
                                >
                                    <X aria-hidden="true" className="size-3" />
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

/** The worker whose `~/.claude` a new item goes into; it must show its personal items. */
function MachinePicker({
    workers,
    value,
    onChange,
}: {
    readonly workers: readonly { id: string; name: string; showGlobalSkills: boolean }[];
    readonly value: string | null;
    readonly onChange: (workerId: string) => void;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const labelId = useId();
    const picked = workers.find(({ id }) => id === value);
    if (workers.length === 0) {
        return <p className="text-warn-text">{t('suggestion.create.noWorkerOnline')}</p>;
    }
    return (
        <div className="grid gap-1.5">
            <span id={labelId} className="text-label">
                {t('suggestion.create.worker')}
            </span>
            <Select value={value ?? undefined} onValueChange={onChange}>
                <SelectTrigger aria-labelledby={labelId}>
                    <SelectValue placeholder={t('suggestion.create.pickWorker')} />
                </SelectTrigger>
                <SelectContent>
                    {workers.map((worker) => (
                        <SelectItem key={worker.id} value={worker.id}>
                            {worker.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {picked !== undefined && !picked.showGlobalSkills && (
                <p className="text-warn-text">
                    {t('suggestion.create.personalOff', { name: picked.name })}
                </p>
            )}
        </div>
    );
}

/** The done state: where the item was made, with a link to it and to its pull request. */
function CreatedLine({
    workspaceId,
    kind,
    result,
}: {
    readonly workspaceId: string;
    readonly kind: 'createSkill' | 'createAgent';
    readonly result: ChatAppliedResult;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const api = useApiClient();
    const repositoryName = useRepositoryName(workspaceId, result.repositoryId);
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const workerName = workers.data?.workers.find(({ id }) => id === result.workerId)?.name;
    const name = result.name ?? '';
    const isSkill = kind === 'createSkill';
    const to =
        result.place === ItemPlace.Landed && result.itemId !== null
            ? isSkill
                ? `/skills/${result.itemId}`
                : `/agents/${result.itemId}`
            : result.place === ItemPlace.Repository && result.repositoryId !== null
              ? `/${isSkill ? 'skills' : 'agents'}/repo/${result.repositoryId}/${encodeURIComponent(name)}`
              : result.place === ItemPlace.Machine && result.workerId !== null
                ? `/${isSkill ? 'skills' : 'agents'}/global/${result.workerId}/${encodeURIComponent(name)}`
                : undefined;
    const where =
        result.place === ItemPlace.Repository
            ? t('suggestion.create.createdInRepo', { name: repositoryName ?? '' })
            : result.place === ItemPlace.Machine
              ? t('suggestion.create.createdOnMachine', { name: workerName ?? '' })
              : t('suggestion.create.createdInLanded');
    return (
        <div className="grid gap-1.5">
            <p className="flex flex-wrap items-center gap-x-1.5 text-ok-text">
                <span className="font-semibold">{where}</span>
                {result.path !== null && (
                    <>
                        <span aria-hidden="true">·</span>
                        {to !== undefined ? (
                            <Link
                                to={to}
                                className="font-mono text-mono-sm underline underline-offset-3"
                            >
                                {result.path}
                            </Link>
                        ) : (
                            <span className="font-mono text-mono-sm">{result.path}</span>
                        )}
                    </>
                )}
                {result.path === null && to !== undefined && (
                    <>
                        <span aria-hidden="true">·</span>
                        <Link to={to} className="underline underline-offset-3">
                            {t(
                                isSkill
                                    ? 'suggestion.create.openSkill'
                                    : 'suggestion.create.openAgent',
                                { name },
                            )}
                        </Link>
                    </>
                )}
            </p>
            {result.prUrl !== null && (
                <p>
                    <a
                        href={result.prUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-link underline underline-offset-3"
                    >
                        <ExternalLink aria-hidden="true" className="size-3.5" />
                        {t('suggestion.create.pullRequest')}
                        <span className="sr-only">{t('suggestion.create.newTab')}</span>
                    </a>
                </p>
            )}
        </div>
    );
}
