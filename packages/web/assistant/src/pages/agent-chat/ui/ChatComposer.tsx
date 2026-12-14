import { MAX_CHAT_MESSAGE_LENGTH } from '@landed/contracts';
import { Button, fieldFocusRing, focusRingField, focusRingInside } from '@landed/design-system';
import { ArrowUp, Square } from 'lucide-react';
import { useId, useState, type FormEvent, type KeyboardEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSISTANT_NAMESPACE } from '../../../shared/i18n/assistant-messages';

export interface ChatComposerProps {
    readonly agent: string;
    /** An open question waits: what is written answers it. */
    readonly answersQuestion: boolean;
    /** An answer is being written: Stop instead of Send. */
    readonly running: boolean;
    readonly pending: boolean;
    readonly stopping: boolean;
    readonly disabled: boolean;
    /** Sends the text; resolves true once it was taken, so the field empties. */
    readonly onSend: (text: string) => Promise<boolean>;
    readonly onStop: () => void;
    readonly error: string | null;
    readonly inputRef?: Ref<HTMLTextAreaElement>;
}

/** The chat's composer: Enter sends, Shift+Enter starts a new line; Stop while it answers. */
export function ChatComposer({
    agent,
    answersQuestion,
    running,
    pending,
    stopping,
    disabled,
    onSend,
    onStop,
    error,
    inputRef,
}: ChatComposerProps) {
    const { t } = useTranslation(ASSISTANT_NAMESPACE);
    const inputId = useId();
    const hintId = useId();
    const errorId = useId();
    const [text, setText] = useState('');
    const canSend = text.trim() !== '' && !running && !pending && !disabled;

    const send = async (event?: FormEvent) => {
        event?.preventDefault();
        if (!canSend) return;
        if (await onSend(text.trim())) setText('');
    };
    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void send();
        }
    };

    return (
        <form
            aria-label={t('chats.chat.composer', { agent })}
            className="grid gap-1.5 px-6 pt-2 pb-4 lg:px-8"
            onSubmit={(event) => void send(event)}
        >
            {error !== null && (
                <p
                    id={errorId}
                    role="alert"
                    className="rounded-sm bg-err-bg px-3 py-2 text-small text-err-text"
                >
                    {error}
                </p>
            )}
            <div
                {...focusRingField}
                className={`flex items-end gap-2 rounded-panel border border-line-2 bg-raised px-3 py-2 transition-[border-color] duration-150 ${fieldFocusRing}`}
            >
                <label htmlFor={inputId} className="sr-only">
                    {t('chats.chat.composer', { agent })}
                </label>
                <textarea
                    ref={inputRef}
                    id={inputId}
                    value={text}
                    rows={2}
                    maxLength={MAX_CHAT_MESSAGE_LENGTH}
                    placeholder={
                        answersQuestion
                            ? t('chats.chat.answerPlaceholder')
                            : t('chats.chat.placeholder')
                    }
                    aria-describedby={error !== null ? `${hintId} ${errorId}` : hintId}
                    {...focusRingInside}
                    className="max-h-60 min-h-12 flex-1 resize-none bg-transparent py-1 text-body outline-none placeholder:text-muted-foreground"
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={onKeyDown}
                />
                {running ? (
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={stopping}
                        onClick={onStop}
                    >
                        <Square aria-hidden="true" className="size-3" />
                        {t('chats.chat.stop')}
                    </Button>
                ) : (
                    <Button
                        type="submit"
                        size="sm"
                        aria-label={t('chats.chat.send')}
                        disabled={!canSend}
                        loading={pending}
                    >
                        <ArrowUp aria-hidden="true" className="size-4" />
                    </Button>
                )}
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-[0.75rem] text-muted-foreground">
                <p id={hintId}>{t('chats.chat.hint')}</p>
                <p>{t('chats.chat.asksHint', { agent })}</p>
            </div>
        </form>
    );
}
