import { Link } from '@tanstack/react-router';
import type { ChatSuggestion, ProposalPreview } from '@landed/contracts';
import { Badge, Button, CodeEditor, CodeLanguage, Spinner } from '@landed/design-system';
import { PipelineMiniMap } from '@landed/web-pipeline';
import { useAnnounce } from '@landed/web-shell';
import {
    AlertTriangle,
    Ban,
    BookText,
    Boxes,
    Brain,
    Check,
    CircleSlash,
    FolderCog,
    HardDrive,
    Inbox,
    LayoutTemplate,
    Link2,
    ListPlus,
    Play,
    RotateCcw,
    Settings2,
    ShieldAlert,
    Square,
    StickyNote,
    Tag,
    Ticket,
    Trash2,
    Undo2,
    Workflow,
    Zap,
} from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';
import type { ChainStep } from '../model/chain';
import { useProposalActions } from '../model/proposal-actions';
import { Diff } from './Diff';
import { DismissedSuggestion } from './SuggestionShell';
import { useDismissSuggestion } from '../api/apply-suggestion';

/** Each proposal kind's icon. */
const ICONS: Partial<Record<ChatSuggestion['kind'], ReactNode>> = {
    createBlock: <Boxes />,
    updateBlock: <Boxes />,
    deleteBlock: <Trash2 />,
    createFlow: <Workflow />,
    updateFlow: <Workflow />,
    createInstruction: <BookText />,
    updateInstruction: <BookText />,
    deleteInstruction: <Trash2 />,
    createMemory: <Brain />,
    updateMemory: <Brain />,
    archiveMemory: <Brain />,
    createPage: <LayoutTemplate />,
    updateAgent: <Settings2 />,
    updateMachineItem: <HardDrive />,
    createTicket: <ListPlus />,
    startTicket: <Play />,
    stopTicket: <Square />,
    rerunStep: <RotateCcw />,
    answerInbox: <Inbox />,
    actOnInbox: <Inbox />,
    updateTicket: <Tag />,
    agentNote: <StickyNote />,
    pinAgents: <Ticket />,
    updateProject: <FolderCog />,
    createPipeline: <Workflow />,
    renamePipeline: <Workflow />,
    setDefaultPipeline: <Workflow />,
    deletePipeline: <Trash2 />,
    pipelineChange: <Workflow />,
};

const LANGUAGES: readonly string[] = Object.values(CodeLanguage);

/** Where a proposal's title leads, once there is something to open. */
function linkOf(suggestion: ChatSuggestion): string | undefined {
    if (suggestion.result?.path?.startsWith('/')) return suggestion.result.path;
    if (suggestion.projectId !== null && suggestion.number !== null) {
        return `/projects/${suggestion.projectId}/tickets/${suggestion.number}`;
    }
    switch (suggestion.kind) {
        case 'updateBlock':
        case 'updateFlow':
            return `/blocks/${suggestion.blockId}`;
        case 'updateAgent':
            return `/agents/${suggestion.agentId}`;
        case 'updateInstruction':
            return `/instructions/${suggestion.instructionId}`;
        case 'updateMemory':
        case 'archiveMemory':
            return `/memory/${suggestion.memoryId}`;
        case 'pipelineChange':
        case 'renamePipeline':
        case 'setDefaultPipeline':
            return suggestion.projectId === null
                ? undefined
                : `/projects/${suggestion.projectId}/pipelines/${suggestion.pipelineId ?? ''}`;
        case 'updateProject':
            return `/projects/${suggestion.projectId}/settings`;
        default:
            return undefined;
    }
}

export interface ProposalCardProps {
    readonly workspaceId: string;
    readonly conversationId: string;
    readonly suggestion: ChatSuggestion;
    readonly step: ChainStep | undefined;
}

/**
 * A proposal the API applies: what it is about, why, a compact preview (fields before → after,
 * code read only or as a diff, a map with what is new or changed), what it will do, badges for
 * a second confirm, "can't be undone" and safe changes, and its state (applied, auto-applied,
 * failed with why, undone). Apply is disabled, with why, for a person who may not apply it.
 */
export function ProposalCard({ workspaceId, conversationId, suggestion, step }: ProposalCardProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const announce = useAnnounce();
    const titleId = useId();
    const actions = useProposalActions();
    const [working, setWorking] = useState<'apply' | 'undo' | null>(null);
    const dismiss = useDismissSuggestion({
        workspaceId,
        conversationId,
        suggestionId: suggestion.id,
    });
    if (suggestion.dismissed) return <DismissedSuggestion suggestion={suggestion} />;
    const meta = suggestion.meta;
    const preview = meta?.preview ?? null;
    const done = suggestion.applied && !suggestion.undone;
    const needs = step?.needs ?? [];
    const blocked = meta?.blocked ?? null;
    const to = linkOf(suggestion);
    const run = async (which: 'apply' | 'undo') => {
        if (actions === null) return;
        setWorking(which);
        try {
            if (which === 'apply') await actions.apply([suggestion.id]);
            else await actions.undo([suggestion.id]);
            announce(t(which === 'apply' ? 'proposal.appliedAnnounce' : 'proposal.undoneAnnounce'));
        } catch {
            // The card shows the error the API recorded.
        } finally {
            setWorking(null);
        }
    };
    return (
        <article
            aria-labelledby={titleId}
            className="grid gap-2.5 rounded-ctl border border-line-2 bg-raised p-3 text-small"
        >
            <header className="flex min-w-0 items-start gap-2">
                {step?.number != null && (
                    <span
                        aria-hidden="true"
                        className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold ${
                            done ? 'bg-ok-bg text-ok-text' : 'bg-muted-bg text-text-2'
                        }`}
                    >
                        {done ? <Check className="size-3" /> : step.number}
                    </span>
                )}
                <span aria-hidden="true" className="mt-0.5 text-muted-foreground [&>svg]:size-4">
                    {ICONS[suggestion.kind] ?? <Zap />}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
                        {t(`suggestion.kind.${suggestion.kind}`)}
                    </p>
                    <h4 id={titleId} className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                        {to === undefined || (!done && suggestion.kind.startsWith('create')) ? (
                            suggestion.title
                        ) : (
                            <Link to={to} className="text-foreground hover:underline">
                                {suggestion.title}
                            </Link>
                        )}
                    </h4>
                </div>
                <StateBadge suggestion={suggestion} />
            </header>
            {suggestion.reason !== '' && <p className="text-text-2">{suggestion.reason}</p>}
            {meta !== null && !done && (
                <ul className="flex flex-wrap gap-1.5" aria-label={t('proposal.traits')}>
                    {meta.confirm !== null && (
                        <li>
                            <Badge variant="warn">
                                <ShieldAlert aria-hidden="true" className="size-3" />
                                {t('proposal.asksConfirm')}
                            </Badge>
                        </li>
                    )}
                    {!meta.undoable && (
                        <li>
                            <Badge variant="neutral">
                                <CircleSlash aria-hidden="true" className="size-3" />
                                {t('proposal.noUndo')}
                            </Badge>
                        </li>
                    )}
                    {meta.safe && (
                        <li>
                            <Badge variant="info">{t('proposal.safe')}</Badge>
                        </li>
                    )}
                </ul>
            )}
            {preview !== null && !done && <Preview preview={preview} title={suggestion.title} />}
            {meta?.confirm != null && !done && (
                <p className="flex items-start gap-1.5 rounded-sm bg-warn-bg px-2 py-1 text-warn-text">
                    <AlertTriangle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                    {meta.confirm}
                </p>
            )}
            {meta?.undoNote != null && !done && (
                <p className="text-[0.75rem] text-muted-foreground">{meta.undoNote}</p>
            )}
            {!done &&
                needs.map((made) => (
                    <p
                        key={made.ref}
                        className="flex items-center gap-1.5 rounded-sm bg-warn-bg px-2 py-1 text-warn-text"
                    >
                        <Link2 aria-hidden="true" className="size-3.5 shrink-0" />
                        {t('suggestion.needs', { name: made.name, step: made.step })}
                    </p>
                ))}
            {suggestion.error !== null && (
                <p role="alert" className="rounded-sm bg-err-bg px-2 py-1 text-err-text">
                    {suggestion.error}
                </p>
            )}
            <footer className="flex flex-wrap items-center justify-end gap-2">
                {!done && (
                    <Button
                        size="sm"
                        variant="ghost"
                        className="me-auto"
                        onClick={() => void dismiss.mutateAsync()}
                        disabled={dismiss.isPending}
                        aria-describedby={titleId}
                    >
                        {t('suggestion.dismiss')}
                    </Button>
                )}
                {!done && blocked !== null && (
                    <span className="flex items-center gap-1 text-muted-foreground">
                        <Ban aria-hidden="true" className="size-3.5" />
                        {blocked}
                    </span>
                )}
                {done && suggestion.canUndo && (
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void run('undo')}
                        disabled={actions === null || actions.busy}
                        aria-describedby={titleId}
                    >
                        {working === 'undo' ? (
                            <Spinner className="size-3.5" />
                        ) : (
                            <Undo2 aria-hidden="true" />
                        )}
                        {t('proposal.undo')}
                    </Button>
                )}
                {done && !suggestion.canUndo && meta?.undoable === false && (
                    <span className="text-muted-foreground">{t('proposal.noUndoDone')}</span>
                )}
                {!done && (
                    <Button
                        size="sm"
                        onClick={() => void run('apply')}
                        disabled={
                            actions === null || actions.busy || blocked !== null || needs.length > 0
                        }
                        aria-describedby={titleId}
                    >
                        {working === 'apply' && <Spinner className="size-3.5" />}
                        {t(suggestion.undone ? 'proposal.applyAgain' : 'suggestion.apply')}
                    </Button>
                )}
            </footer>
        </article>
    );
}

/** Applied, auto-applied, undone or failed. */
export function StateBadge({ suggestion }: { readonly suggestion: ChatSuggestion }) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    if (suggestion.applied && !suggestion.undone) {
        return (
            <Badge variant="ok">
                <Check aria-hidden="true" className="size-3" />
                {t(suggestion.autoApplied ? 'proposal.autoApplied' : 'suggestion.appliedBadge')}
            </Badge>
        );
    }
    if (suggestion.undone) return <Badge variant="neutral">{t('proposal.undone')}</Badge>;
    if (suggestion.error !== null) return <Badge variant="err">{t('proposal.failed')}</Badge>;
    return null;
}

/** A proposal's preview: the fields that change, its code, its map, what it will do. */
function Preview({
    preview,
    title,
}: {
    readonly preview: ProposalPreview;
    readonly title: string;
}) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const code = preview.code;
    const language = (
        code !== null && LANGUAGES.includes(code.language) ? code.language : CodeLanguage.Plain
    ) as CodeLanguage;
    return (
        <div className="grid gap-2">
            {preview.fields.length > 0 && (
                <table className="w-full table-fixed border-collapse text-[0.75rem]">
                    <caption className="sr-only">{t('proposal.changesOf', { title })}</caption>
                    <thead className="sr-only">
                        <tr>
                            <th scope="col">{t('proposal.field')}</th>
                            <th scope="col">{t('proposal.before')}</th>
                            <th scope="col">{t('proposal.after')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {preview.fields.map((field) => (
                            <tr key={field.label} className="border-b border-line last:border-0">
                                <th
                                    scope="row"
                                    className="w-28 py-1 pe-2 text-start align-top font-medium text-text-2"
                                >
                                    {field.label}
                                </th>
                                <td className="py-1 align-top [overflow-wrap:anywhere]">
                                    {field.before !== null && (
                                        <span className="me-1 text-err-text line-through decoration-err-text/40">
                                            {field.before}
                                        </span>
                                    )}
                                    {field.before !== null && field.after !== null && (
                                        <span aria-hidden="true" className="me-1 text-faint">
                                            →
                                        </span>
                                    )}
                                    {field.after !== null ? (
                                        <span className="text-ok-text">{field.after}</span>
                                    ) : (
                                        <span className="text-muted-foreground italic">
                                            {t('proposal.none')}
                                        </span>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            {code !== null &&
                (code.before !== null ? (
                    <Diff before={code.before} after={code.text} />
                ) : (
                    <CodeEditor
                        value={code.text}
                        language={language}
                        readOnly
                        maxHeight="14rem"
                        aria-label={t('proposal.code', { title })}
                    />
                ))}
            {preview.graph !== null && (
                <div className="rounded-sm border border-line bg-background p-2">
                    <PipelineMiniMap
                        graph={preview.graph.graph}
                        marks={preview.graph.marks}
                        newLabel={t('suggestion.pipeline.newTag')}
                        label={t('proposal.mapLabel', { title })}
                        className="max-h-56"
                    />
                </div>
            )}
            {preview.notes.length > 0 && (
                <ul className="grid gap-0.5 text-text-2">
                    {preview.notes.map((note) => (
                        <li key={note}>{note}</li>
                    ))}
                </ul>
            )}
        </div>
    );
}
