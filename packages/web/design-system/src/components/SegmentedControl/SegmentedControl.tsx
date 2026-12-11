import {
    useId,
    useLayoutEffect,
    useRef,
    useState,
    type ComponentProps,
    type CSSProperties,
    type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';

export interface SegmentedControlOption {
    readonly value: string;
    readonly label: ReactNode;
    /** Shown muted after the label and read with it ("Fail 23"); 0 is shown too. */
    readonly count?: number;
    readonly disabled?: boolean;
}

export interface SegmentedControlProps
    extends Omit<ComponentProps<'fieldset'>, 'onChange' | 'defaultValue'> {
    /** The group's name, in its `<legend>`. */
    readonly legend: ReactNode;
    /** Hides the legend visually; it stays the group's name. */
    readonly legendHidden?: boolean;
    readonly options: readonly SegmentedControlOption[];
    /** The radios' shared `name`; generated when none is given. */
    readonly name?: string;
    /** Controlled value; the control then only reports choices through `onValueChange`. */
    readonly value?: string;
    readonly defaultValue?: string;
    readonly onValueChange?: (value: string) => void;
}

/**
 * One choice among a few, as native radios in a `<fieldset>`: Tab enters the group on the
 * checked option and the arrow keys move and choose, as the browser does. The options sit in
 * a `muted-bg` bar that wraps onto more lines; the checked one is raised on `bg` with a `line`
 * edge. Each option keeps a transparent edge that forced colours draw, the checked one a 2px
 * `Highlight` edge, and keyboard focus rings the whole option.
 */
export function SegmentedControl({
    legend,
    legendHidden = false,
    options,
    name,
    value,
    defaultValue,
    onValueChange,
    className,
    ...props
}: SegmentedControlProps) {
    const generatedName = useId();
    const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
    const controlled = value !== undefined;
    const checkedValue = controlled ? value : uncontrolledValue;

    // The raised thumb slides under the checked option: measured from the option, so
    // options of any width and a wrapped bar work; without a measure the option draws its own.
    const bar = useRef<HTMLDivElement>(null);
    const [thumb, setThumb] = useState<CSSProperties | null>(null);
    useLayoutEffect(() => {
        const checked = bar.current?.querySelector<HTMLElement>('label:has(input:checked)');
        if (!checked || checked.offsetWidth === 0) {
            setThumb(null);
            return;
        }
        setThumb({
            transform: `translate(${checked.offsetLeft}px, ${checked.offsetTop}px)`,
            width: checked.offsetWidth,
            height: checked.offsetHeight,
        });
    }, [checkedValue, options]);

    const choose = (option: string) => {
        if (!controlled) setUncontrolledValue(option);
        onValueChange?.(option);
    };

    return (
        <fieldset className={cn('m-0 min-w-0 border-0 p-0', className)} {...props}>
            <legend className={cn('mb-1.5 text-label text-foreground', legendHidden && 'sr-only')}>
                {legend}
            </legend>
            <div
                ref={bar}
                className="relative flex flex-wrap gap-1 rounded-ctl border border-line bg-muted-bg p-[3px]"
            >
                {thumb && (
                    <span
                        aria-hidden="true"
                        data-slot="segmented-thumb"
                        className="absolute top-0 left-0 rounded-[5px] bg-raised shadow-[0_0_0_1px_var(--line-2),var(--thumb-shadow)] transition-[transform,width,height] duration-300 ease-[var(--spring)] forced-colors:hidden"
                        style={thumb}
                    />
                )}
                {options.map((option) => (
                    <label
                        key={option.value}
                        className={cn(
                            'relative inline-flex min-h-6 cursor-pointer items-center gap-1.5 rounded-[5px] border border-transparent px-2.5 text-small font-medium text-muted-foreground transition-colors duration-200 hover:text-foreground',
                            'has-checked:text-foreground',
                            !thumb && 'has-checked:border-line has-checked:bg-raised',
                            'has-focus-visible:shadow-focus has-focus-visible:outline-2 has-focus-visible:outline-transparent',
                            'forced-colors:has-checked:border-2 forced-colors:has-checked:border-[color:Highlight]',
                            'has-disabled:cursor-not-allowed has-disabled:opacity-50',
                        )}
                    >
                        <input
                            type="radio"
                            className="sr-only"
                            name={name ?? generatedName}
                            value={option.value}
                            disabled={option.disabled}
                            checked={checkedValue === option.value}
                            onChange={() => choose(option.value)}
                        />
                        <span>{option.label}</span>
                        {option.count !== undefined && (
                            <>
                                {' '}
                                <span className="font-mono text-mono-sm text-muted-foreground">
                                    {option.count}
                                </span>
                            </>
                        )}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}
