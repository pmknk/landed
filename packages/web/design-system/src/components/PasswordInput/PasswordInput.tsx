import { Eye, EyeOff } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { actionFocusRing } from '../../lib/focus-ring';
import { Input, type InputProps } from '../Input/Input';

export interface PasswordInputProps extends Omit<InputProps, 'type'> {
    /** The toggle's name (ADR 0007); "Show password" by default, whatever the state. */
    readonly toggleLabel?: string;
    /** Controlled visibility; the component then only reports presses through `onVisibleChange`. */
    readonly visible?: boolean;
    readonly defaultVisible?: boolean;
    readonly onVisibleChange?: (visible: boolean) => void;
}

type InputSize = NonNullable<InputProps['inputSize']>;

/** The toggle inside the field's edge (ADR 0019): 24px at sm and md, 32px at lg. */
const TOGGLE_SIZE: Record<InputSize, string> = {
    sm: 'end-0.5 top-0.5 size-6 [&_svg]:size-4',
    md: 'end-1 top-1 size-6 [&_svg]:size-4',
    lg: 'end-1 top-1 size-8',
};

/** End padding wider than the toggle and its offset, so text never runs under it. */
const INPUT_END_PADDING: Record<InputSize, string> = {
    sm: 'pe-8',
    md: 'pe-8',
    lg: 'pe-10',
};

/**
 * A password Input with a show/hide toggle at its end (ADR 0006, R5). Every prop but `type`,
 * and the ref, go to the `<input>`. The toggle keeps focus when pressed, and submitting the
 * enclosing form hides a shown password again, so password managers see a password field.
 */
export function PasswordInput({
    id,
    toggleLabel = 'Show password',
    visible,
    defaultVisible = false,
    onVisibleChange,
    inputSize,
    autoComplete = 'current-password',
    disabled,
    className,
    ...props
}: PasswordInputProps) {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const size = inputSize ?? 'md';
    const [ownVisible, setOwnVisible] = useState(defaultVisible);
    const shown = visible ?? ownVisible;
    const wrapperRef = useRef<HTMLDivElement>(null);

    const setShown = useCallback(
        (next: boolean) => {
            if (visible === undefined) setOwnVisible(next);
            onVisibleChange?.(next);
        },
        [visible, onVisibleChange],
    );

    // Hide again when the input's form is submitted: the input's `form`, which follows a
    // `form` attribute to a form elsewhere on the page (the caller's ref is the input's, so it
    // is found through the wrapper). Listening only while shown reports one hide.
    const formAttribute = props.form;
    useEffect(() => {
        const form = wrapperRef.current?.querySelector('input')?.form;
        if (!shown || !form) return;
        const hide = () => setShown(false);
        form.addEventListener('submit', hide);
        return () => form.removeEventListener('submit', hide);
    }, [shown, setShown, formAttribute]);

    const ToggleIcon = shown ? EyeOff : Eye;

    return (
        <div ref={wrapperRef} data-slot="password-input" className="relative">
            <Input
                {...props}
                id={inputId}
                type={shown ? 'text' : 'password'}
                inputSize={size}
                autoComplete={autoComplete}
                disabled={disabled}
                className={cn(INPUT_END_PADDING[size], className)}
            />
            <button
                type="button"
                aria-label={toggleLabel}
                aria-pressed={shown}
                aria-controls={inputId}
                disabled={disabled}
                onClick={() => setShown(!shown)}
                className={cn(
                    'absolute inline-flex items-center justify-center rounded-ctl text-muted-foreground',
                    'hover:bg-muted-bg hover:text-foreground',
                    actionFocusRing,
                    'disabled:pointer-events-none disabled:opacity-50',
                    '[&_svg]:size-4 [&_svg]:shrink-0',
                    TOGGLE_SIZE[size],
                )}
            >
                <ToggleIcon aria-hidden="true" />
            </button>
        </div>
    );
}
