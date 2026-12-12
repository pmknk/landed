import { InboxErrorCode, type InboxItem } from '@landed/contracts';
import { Button, Field, SegmentedControl } from '@landed/design-system';
import { ApiError, useAnnounce } from '@landed/web-shell';
import { Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TICKETS_NAMESPACE } from '../../../shared/i18n/tickets-messages';
import { dataOf, missingFieldsOf, OutputFields } from '../../../shared/ui/OutputFields';
import { CHOICE_CARD, TEXTAREA } from '../../../shared/ui/text-styles';
import { useAnswerInboxItem } from '../api/answer.mutation';

export interface AnswerQuestionProps {
    readonly workspaceId: string;
    /** An open question. */
    readonly item: InboxItem;
    /** Once it is answered. */
    readonly onAnswered?: () => void;
}

/**
 * The answer to a question. A person block's: one of its outputs (Approve, Reject…) with that
 * output's fields and a comment for the next step (handed on as `note`; an agent the answer goes
 * back to reads it). An agent's: one of its suggested answers, or the person's own
 * words, or both; they go back to the agent, which goes on. Who answered is kept.
 */
export function AnswerQuestion({ workspaceId, item, onAnswered }: AnswerQuestionProps) {
    const { t } = useTranslation(TICKETS_NAMESPACE);
    const announce = useAnnounce();
    const answer = useAnswerInboxItem(workspaceId, item.id);
    const fromAgent = item.source === 'agent';
    const [output, setOutput] = useState<string>(item.outputs[0]?.key ?? '');
    const [suggestion, setSuggestion] = useState<string>('');
    const [values, setValues] = useState<Record<string, string>>({});
    const [text, setText] = useState('');
    const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
    const [problem, setProblem] = useState<string | null>(null);
    const chosen = item.outputs.find(({ key }) => key === output);

    async function send(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        if (answer.isPending) return;
        setProblem(null);
        if (fromAgent) {
            const words = [suggestion, text.trim()].filter((part) => part !== '').join('\n\n');
            if (words === '') {
                setProblem(t('answer.needText'));
                return;
            }
            await submit({ output: null, data: {}, text: words });
            return;
        }
        if (chosen === undefined) return;
        const empty = missingFieldsOf(chosen, values);
        setMissing(empty);
        if (empty.size > 0) return;
        await submit({ output: chosen.key, data: dataOf(chosen, values), text: text.trim() });
    }

    async function submit(input: Parameters<typeof answer.mutateAsync>[0]): Promise<void> {
        try {
            await answer.mutateAsync(input);
            announce(t('answer.sent', { key: item.ticketKey }), { snackbar: 'ok' });
            onAnswered?.();
        } catch (error) {
            const code = error instanceof ApiError ? error.code : undefined;
            setProblem(
                code === InboxErrorCode.enum.InboxItemClosed
                    ? t('answer.closed')
                    : code === InboxErrorCode.enum.InvalidAnswer
                      ? t('answer.invalid')
                      : t('answer.failed'),
            );
        }
    }

    return (
        <form noValidate onSubmit={(event) => void send(event)} className="flex flex-col gap-4">
            {fromAgent ? (
                item.suggestions.length > 0 && (
                    <fieldset className="flex flex-col gap-2.5">
                        <legend className="mb-2 text-text-2">
                            {t('answer.suggestions', { agent: item.agentName ?? item.nodeTitle })}
                        </legend>
                        {item.suggestions.map((option) => (
                            <label key={option.label} className={CHOICE_CARD}>
                                <input
                                    type="radio"
                                    name={`${item.id}-suggestion`}
                                    value={option.label}
                                    checked={suggestion === option.label}
                                    onChange={() => setSuggestion(option.label)}
                                    className="mt-1 accent-[var(--indicator)]"
                                />
                                <span className="flex flex-col">
                                    <span className="font-medium text-foreground">
                                        {option.label}
                                    </span>
                                    {option.description !== '' && (
                                        <span className="text-small text-text-2">
                                            {option.description}
                                        </span>
                                    )}
                                </span>
                            </label>
                        ))}
                    </fieldset>
                )
            ) : (
                <>
                    <SegmentedControl
                        legend={t('answer.choose')}
                        options={item.outputs.map(({ key, label }) => ({ value: key, label }))}
                        value={output}
                        onValueChange={(value) => {
                            setOutput(value);
                            setMissing(new Set());
                        }}
                    />
                    {chosen && (
                        <OutputFields
                            output={chosen}
                            values={values}
                            missing={missing}
                            onChange={(field, value) =>
                                setValues((current) => ({ ...current, [field]: value }))
                            }
                        />
                    )}
                </>
            )}
            {(fromAgent || chosen !== undefined) && (
                <Field
                    label={fromAgent ? t('answer.ownWords') : t('answer.note')}
                    description={fromAgent ? undefined : t('answer.noteHint')}
                >
                    <textarea
                        rows={3}
                        className={TEXTAREA}
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                    />
                </Field>
            )}
            {problem !== null && (
                <p role="alert" className="text-small text-err-text">
                    {problem}
                </p>
            )}
            <div>
                <Button type="submit" loading={answer.isPending} loadingLabel="">
                    <Send aria-hidden="true" />
                    {fromAgent
                        ? t('answer.sendToAgent', { agent: item.agentName ?? item.nodeTitle })
                        : chosen
                          ? t('answer.sendOutput', { output: chosen.label })
                          : t('answer.send')}
                </Button>
            </div>
        </form>
    );
}
