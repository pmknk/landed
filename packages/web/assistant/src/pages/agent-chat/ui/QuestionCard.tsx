import type { ChatQuestion } from '@landed/contracts';
import { Badge, Button } from '@landed/design-system';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

export interface QuestionCardProps {
    readonly agent: string;
    readonly question: ChatQuestion;
    readonly pending: boolean;
    readonly onAnswer: (text: string) => void;
    /** "Other…": the person writes the answer in the composer. */
    readonly onOther: () => void;
}

/**
 * The agent's open question in the chat: "Waiting for you · <Agent> asks", the question, its
 * suggested answers as buttons and "Other…", which moves to the composer.
 */
export function QuestionCard({ agent, question, pending, onAnswer, onOther }: QuestionCardProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const headingId = useId();
    return (
        <section
            aria-labelledby={headingId}
            className="grid gap-2.5 rounded-panel border border-warn/50 bg-warn-bg/50 px-4 py-3.5"
        >
            <p className="flex flex-wrap items-center gap-2 text-small">
                <Badge variant="warn">{t('chats.chat.question.waiting')}</Badge>
                <span className="font-semibold text-warn-text">
                    {t('chats.chat.question.asks', { agent })}
                </span>
            </p>
            <h4 id={headingId} className="font-semibold whitespace-pre-wrap">
                {question.text}
            </h4>
            {question.suggestions.some((one) => one.description !== '') && (
                <ul className="grid gap-1 text-small text-text-2">
                    {question.suggestions
                        .filter((one) => one.description !== '')
                        .map((one) => (
                            <li key={one.label}>
                                <span className="font-semibold text-foreground">{one.label}</span>
                                {' — '}
                                {one.description}
                            </li>
                        ))}
                </ul>
            )}
            <div className="flex flex-wrap gap-2">
                {question.suggestions.map((one) => (
                    <Button
                        key={one.label}
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={pending}
                        onClick={() => onAnswer(one.label)}
                    >
                        {one.label}
                    </Button>
                ))}
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="border-dashed border-line-3"
                    onClick={onOther}
                >
                    {t('chats.chat.question.other')}
                </Button>
            </div>
        </section>
    );
}
