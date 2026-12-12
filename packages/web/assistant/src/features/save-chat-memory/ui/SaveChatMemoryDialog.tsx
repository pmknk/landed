import {
    MAX_MEMORY_DESCRIPTION_LENGTH,
    memoryNameOf,
    SaveAgentChatMemoryInput,
    type AgentChat,
    type ChatMessage,
    type Project,
    type Role,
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
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Link } from '@tanstack/react-router';
import { Info } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { chatFailureOf, plainText } from '../../../entities/agent-chat';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import { useSaveChatMemory } from '../api/save-chat-memory.mutation';

export interface SaveChatMemoryDialogProps {
    readonly workspaceId: string;
    readonly chat: AgentChat;
    /** The answer it is saved from; the dialog is open while one is given. */
    readonly message: ChatMessage | null;
    readonly onClose: () => void;
    /** The chat's project, when it has one. */
    readonly project: Project | null;
    /** The person's role: an Owner or an Admin saves approved. */
    readonly role: Role | undefined;
}

/** The answer's first sentence, as a memory's description. */
function descriptionOf(text: string): string {
    const plain = plainText(text);
    const sentence = plain.match(/^.+?[.!?](\s|$)/)?.[0]?.trim() ?? plain;
    return sentence.slice(0, MAX_MEMORY_DESCRIPTION_LENGTH);
}

/**
 * "Save as memory" from an answer of a chat: its name, scope (the chat's project or the
 * workspace), description and text, prefilled from the answer. An Owner or an Admin saves it
 * approved; anyone else saves it approved only in a project that saves agents' memories
 * directly, else as a draft for approval, which the dialog says before saving.
 */
export function SaveChatMemoryDialog(props: SaveChatMemoryDialogProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    return (
        <Dialog
            open={props.message !== null}
            onOpenChange={(open) => {
                if (!open) props.onClose();
            }}
        >
            <DialogContent closeLabel={t('chats.chat.cancel')} className="max-w-[36rem] gap-0 p-0">
                {props.message !== null && <SaveForm {...props} message={props.message} />}
            </DialogContent>
        </Dialog>
    );
}

function SaveForm({
    workspaceId,
    chat,
    message,
    onClose,
    project,
    role,
}: SaveChatMemoryDialogProps & { readonly message: ChatMessage }) {
    const { t, i18n } = useTranslation(ASSISTANT_NAMESPACE);
    const announce = useAnnounce();
    const save = useSaveChatMemory(workspaceId, chat.id);
    const ids = {
        name: useId(),
        scope: useId(),
        description: useId(),
        body: useId(),
        note: useId(),
    };
    const date = new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(
        new Date(message.createdAt),
    );
    const [name, setName] = useState(memoryNameOf(chat.title));
    const [scope, setScope] = useState<'project' | 'workspace'>(
        project === null ? 'workspace' : 'project',
    );
    const [description, setDescription] = useState(descriptionOf(message.text));
    const [body, setBody] = useState(
        `${message.text.trim()}\n\n${t('chats.memory.fromChat', { title: chat.title, date })}`,
    );
    const admin = role === 'Owner' || role === 'Admin';
    const direct = scope === 'project' && project?.agentMemories === 'saveDirectly';
    const approved = admin || direct;
    const input = SaveAgentChatMemoryInput.safeParse({
        name: memoryNameOf(name),
        description,
        body,
        scope,
    });
    const failure = save.isError ? chatFailureOf(save.error) : null;

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                if (!input.success || save.isPending) return;
                save.mutate(input.data, {
                    onSuccess: (saved) => {
                        announce(
                            t(
                                saved.status === 'approved'
                                    ? 'chats.memory.saved'
                                    : 'chats.memory.savedDraft',
                                { name: saved.name },
                            ),
                            { snackbar: 'ok' },
                        );
                        onClose();
                    },
                });
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('chats.chat.saveAsMemory')}</DialogTitle>
                <DialogDescription>
                    {t('chats.memory.intro', { agent: chat.agent.name })}
                </DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-4 px-6 py-5">
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_13rem]">
                    <div className="grid gap-1.5">
                        <label htmlFor={ids.name} className="font-medium">
                            {t('chats.memory.name')}
                        </label>
                        <Input
                            id={ids.name}
                            value={name}
                            className="font-mono text-mono-sm"
                            aria-invalid={memoryNameOf(name) === ''}
                            onChange={(event) => setName(event.target.value)}
                            onBlur={() => setName(memoryNameOf(name))}
                        />
                    </div>
                    <div className="grid gap-1.5">
                        <span id={ids.scope} className="font-medium">
                            {t('chats.memory.scope')}
                        </span>
                        <Select
                            value={scope}
                            onValueChange={(value) =>
                                setScope(value === 'project' ? 'project' : 'workspace')
                            }
                        >
                            <SelectTrigger aria-labelledby={ids.scope}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {project !== null && (
                                    <SelectItem value="project">
                                        {t('chats.memory.projectScope', { project: project.name })}
                                    </SelectItem>
                                )}
                                <SelectItem value="workspace">
                                    {t('chats.memory.workspaceScope')}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <div className="grid gap-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                        <label htmlFor={ids.description} className="font-medium">
                            {t('chats.memory.description')}
                        </label>
                        <span className="text-small text-muted-foreground tabular-nums">
                            {description.length} / {MAX_MEMORY_DESCRIPTION_LENGTH}
                        </span>
                    </div>
                    <textarea
                        id={ids.description}
                        value={description}
                        rows={2}
                        maxLength={MAX_MEMORY_DESCRIPTION_LENGTH}
                        className="resize-y rounded-ctl border border-line-2 bg-raised px-3 py-2 text-body"
                        onChange={(event) => setDescription(event.target.value)}
                    />
                </div>
                <div className="grid gap-1.5">
                    <label htmlFor={ids.body} className="font-medium">
                        {t('chats.memory.body')}
                        <span className="font-normal text-muted-foreground">
                            {' · '}
                            {t('chats.memory.bodyHint', { agent: chat.agent.name })}
                        </span>
                    </label>
                    <textarea
                        id={ids.body}
                        value={body}
                        rows={9}
                        className="resize-y rounded-ctl border border-line-2 bg-raised px-3 py-2 font-mono text-mono-sm"
                        onChange={(event) => setBody(event.target.value)}
                    />
                </div>
                <p
                    id={ids.note}
                    className={`flex items-start gap-2 rounded-ctl px-3 py-2.5 text-small ${approved ? 'bg-ok-bg text-ok-text' : 'bg-warn-bg text-warn-text'}`}
                >
                    <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    <span>
                        {admin
                            ? t('chats.memory.approvedAdmin')
                            : direct
                              ? t('chats.memory.approvedDirect', { project: project?.name ?? '' })
                              : t(
                                    scope === 'project'
                                        ? 'chats.memory.draftProject'
                                        : 'chats.memory.draftWorkspace',
                                    { project: project?.name ?? '' },
                                )}{' '}
                        {!approved && project !== null && scope === 'project' && (
                            <Link
                                to="/projects/$projectId/settings"
                                params={{ projectId: project.id }}
                                className="text-link underline underline-offset-3"
                            >
                                {t('chats.memory.setting')}
                            </Link>
                        )}
                    </span>
                </p>
                {failure !== null && (
                    <p
                        role="alert"
                        className="rounded-sm bg-err-bg px-3 py-2 text-small text-err-text"
                    >
                        {t(`chats.errors.${failure}`)}
                    </p>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="ghost" onClick={onClose}>
                    {t('chats.chat.cancel')}
                </Button>
                <Button
                    type="submit"
                    disabled={!input.success}
                    loading={save.isPending}
                    aria-describedby={ids.note}
                >
                    {approved ? t('chats.memory.save') : t('chats.memory.saveDraft')}
                </Button>
            </DialogFooter>
        </form>
    );
}
