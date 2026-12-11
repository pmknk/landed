import type { PipelineChangeNote } from '@landed/contracts';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

export interface PipelineChangeListProps {
    /** What each operation of the change did, in order. */
    readonly notes: readonly PipelineChangeNote[];
    /** Where a block's line leads, e.g. to the block on the map; plain text without it. */
    readonly onShow?: (nodeId: string) => void;
    /** The change of a block whose agent another step still has to make: that step's name. */
    readonly pendingName?: (nodeId: string) => string | null;
    readonly className?: string;
}

/**
 * The changes of an Ask AI pipeline change, one line each with its sign: "+ Block Reviewer ·
 * agent: Code reviewer", "~ Wire Developer · Done → Reviewer · was → PR + CI".
 */
export function PipelineChangeList({
    notes,
    onShow,
    pendingName,
    className = '',
}: PipelineChangeListProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    return (
        <ul className={`flex flex-col gap-1.5 text-small ${className}`}>
            {notes.map((note, index) => {
                const pending =
                    note.op === 'addBlock' && pendingName ? pendingName(note.nodeId) : null;
                const text = noteText(t, note, pending);
                return (
                    <li key={index} className="flex items-start gap-2">
                        <NoteSign note={note} />
                        {onShow !== undefined && 'nodeId' in note ? (
                            <button
                                type="button"
                                className="text-left text-foreground underline underline-offset-3"
                                onClick={() => onShow(note.nodeId)}
                            >
                                {text}
                            </button>
                        ) : (
                            <span className="text-text-2 [overflow-wrap:anywhere]">{text}</span>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

/** The sign before a change: + added, ~ changed, − removed. */
function NoteSign({ note }: { readonly note: PipelineChangeNote }) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const kind =
        note.op === 'addBlock' || (note.op === 'addWire' && note.was === null)
            ? 'added'
            : note.op === 'removeBlock' || note.op === 'removeWire'
              ? 'removed'
              : 'changed';
    return (
        <span
            className={`inline-flex size-4 flex-none items-center justify-center rounded-[4px] text-[0.6875rem] font-bold ${
                kind === 'added'
                    ? 'bg-ok-bg text-ok-text'
                    : kind === 'removed'
                      ? 'bg-err-bg text-err-text'
                      : 'bg-warn-bg text-warn-text'
            }`}
        >
            <span aria-hidden="true">
                {kind === 'added' ? '+' : kind === 'removed' ? '−' : '~'}
            </span>
            <span className="sr-only">{t(`aiChange.sign.${kind}`)}</span>
        </span>
    );
}

/** One change as a line: "Block Reviewer · agent: Code reviewer", "Wire Developer · Done → Reviewer". */
function noteText(t: TFunction, note: PipelineChangeNote, pending: string | null): string {
    switch (note.op) {
        case 'addBlock':
            if (pending !== null) {
                return t('aiChange.note.blockOf', {
                    title: note.title,
                    type: t(`aiChange.type.${note.type}`),
                    name: pending,
                });
            }
            return note.itemName === null
                ? t('aiChange.note.block', {
                      title: note.title,
                      type: t(`aiChange.type.${note.type}`),
                  })
                : t('aiChange.note.blockOf', {
                      title: note.title,
                      type: t(`aiChange.type.${note.type}`),
                      name: note.itemName,
                  });
        case 'removeBlock':
            return t('aiChange.note.removeBlock', { title: note.title });
        case 'addWire':
        case 'changeWire': {
            const extras = [
                ...(note.returnMode === 'resume' ? [t('aiChange.note.resume')] : []),
                ...(note.maxLoops !== null
                    ? [t('aiChange.note.max', { count: note.maxLoops })]
                    : []),
                ...(note.was !== null ? [t('aiChange.note.was', { to: note.was })] : []),
            ];
            return [
                t('aiChange.note.wire', { from: note.from, output: note.output, to: note.to }),
                ...extras,
            ].join(' · ');
        }
        case 'removeWire':
            return t('aiChange.note.removeWire', {
                from: note.from,
                output: note.output,
                to: note.to,
            });
        case 'changeBlock':
            return t('aiChange.note.changeBlock', {
                title: note.title,
                fields: note.fields.map((field) => t(`aiChange.field.${field}`)).join(', '),
            });
    }
}
