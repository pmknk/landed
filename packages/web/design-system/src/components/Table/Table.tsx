import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import {
    Children,
    createContext,
    isValidElement,
    useContext,
    useEffect,
    type ComponentProps,
    type ReactNode,
} from 'react';
import { cn } from '../../lib/cn';
import { isDevelopment } from '../../lib/is-development';

// shadcn's table parts, restyled with the Landed tokens. Every part carries its explicit table
// role, so browsers that drop table semantics when `display` changes still expose a table in
// the stacked layout (`stacked:`, up to 40rem; styles/theme.css), where each body row is a
// block of its cells, each cell names its column with its `label`, and the header row is
// visually hidden (still read by screen readers).

/** True inside `TableBody`: a `TableHead` there is a row header. */
const InTableBody = createContext(false);

export type TableProps = ComponentProps<'table'>;

function hasCaption(children: ReactNode): boolean {
    return Children.toArray(children).some(
        (child) => isValidElement(child) && child.type === TableCaption,
    );
}

/**
 * A `<table>`, named by a `TableCaption` child or the caller's `aria-label` /
 * `aria-labelledby`; without a name it warns in development.
 */
export function Table({ className, children, ...props }: TableProps) {
    const unnamed = !hasCaption(children) && !props['aria-label'] && !props['aria-labelledby'];

    useEffect(() => {
        if (!unnamed || !isDevelopment()) return;
        console.warn(
            'Table: the table has no name. Give it a TableCaption (hidden if need be), ' +
                'an aria-label or an aria-labelledby.',
        );
    }, [unnamed]);

    // Rounded (ADR 0045): the frame is a wrapper, since a collapsed-border table draws no radius.
    return (
        <div
            data-slot="table-frame"
            className="overflow-x-auto rounded-box border border-line stacked:overflow-visible"
        >
            <table
                role="table"
                data-slot="table"
                className={cn(
                    'w-full border-collapse text-body stacked:block',
                    '[&>tbody>tr:last-child]:border-b-0',
                    className,
                )}
                {...props}
            >
                {children}
            </table>
        </div>
    );
}

export interface TableCaptionProps extends Omit<ComponentProps<'caption'>, 'hidden'> {
    /** Visually hidden, still the table's name; never the HTML `hidden` attribute. */
    readonly hidden?: boolean;
}

export function TableCaption({ className, hidden = false, ...props }: TableCaptionProps) {
    return (
        <caption
            data-slot="table-caption"
            className={cn(
                hidden ? 'sr-only' : 'caption-top pb-2 text-start text-h4 text-foreground',
                className,
            )}
            {...props}
        />
    );
}

export type TableHeaderProps = ComponentProps<'thead'>;

/** The header row group on `surface`; visually hidden in the stacked layout. */
export function TableHeader({ className, ...props }: TableHeaderProps) {
    return (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- an explicit role keeps the row group when the stacked layout changes its display (TRD Q20)
        <thead
            role="rowgroup"
            data-slot="table-header"
            className={cn('bg-surface stacked:sr-only', className)}
            {...props}
        />
    );
}

export type TableBodyProps = ComponentProps<'tbody'>;

export function TableBody({ className, ...props }: TableBodyProps) {
    return (
        <InTableBody value={true}>
            {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- as on TableHeader */}
            <tbody
                role="rowgroup"
                data-slot="table-body"
                className={cn('stacked:block', className)}
                {...props}
            />
        </InTableBody>
    );
}

export type TableRowProps = ComponentProps<'tr'>;

/**
 * A row, at least 40px tall, separated by a 1px `line`. It is the containing block of a
 * `TableRowLink`'s stretched area at every width; a body row has a `muted-bg` hover.
 */
export function TableRow({ className, ...props }: TableRowProps) {
    return (
        <tr
            role="row"
            data-slot="table-row"
            className={cn(
                'relative h-9 border-b border-line',
                'in-[tbody]:hover:bg-muted-bg motion-safe:transition-colors motion-safe:duration-150',
                'stacked:block stacked:h-auto stacked:py-2',
                className,
            )}
            {...props}
        />
    );
}

const cellVariants = cva('px-3 py-2 align-middle wrap-anywhere stacked:text-start', {
    variants: {
        align: { start: 'text-start', end: 'text-end' },
    },
    defaultVariants: { align: 'start' },
});

const bodyCell =
    'text-body text-foreground stacked:flex stacked:flex-wrap stacked:gap-x-2 stacked:py-1';

type CellAlign = VariantProps<typeof cellVariants>;

export interface TableHeadProps extends Omit<ComponentProps<'th'>, 'align'>, CellAlign {}

/**
 * A column header (`scope="col"`), breaking only between words, or a row header (`scope="row"`)
 * inside `TableBody`, which breaks anywhere like a body cell.
 */
export function TableHead({ className, align, ...props }: TableHeadProps) {
    const inBody = useContext(InTableBody);

    return (
        <th
            role={inBody ? 'rowheader' : 'columnheader'}
            scope={inBody ? 'row' : 'col'}
            data-slot="table-head"
            className={cn(
                cellVariants({ align }),
                inBody
                    ? cn(bodyCell, 'font-semibold')
                    : 'text-small text-muted-foreground wrap-break-word',
                className,
            )}
            {...props}
        />
    );
}

export interface TableCellProps extends Omit<ComponentProps<'td'>, 'align'>, CellAlign {
    /** The column's name, shown before the value in the stacked layout only (`aria-hidden`). */
    readonly label?: ReactNode;
}

/**
 * Controls in a cell (a button, a field, another link) sit above the row link's stretched
 * area, so they stay clickable: positioned, and later in the document than the row link.
 */
const controlsAboveRowLink =
    '[&_button]:relative [&_input]:relative [&_select]:relative [&_textarea]:relative [&_a:not([data-slot=table-row-link])]:relative';

export function TableCell({ className, align, label, children, ...props }: TableCellProps) {
    return (
        <td
            role="cell"
            data-slot="table-cell"
            className={cn(cellVariants({ align }), bodyCell, controlsAboveRowLink, className)}
            {...props}
        >
            {label !== undefined && label !== null && (
                <span
                    aria-hidden="true"
                    className="hidden text-small text-muted-foreground stacked:inline"
                >
                    {label}
                </span>
            )}
            {children}
        </td>
    );
}

export interface TableRowLinkProps extends ComponentProps<'a'> {
    /** Renders the single child (e.g. the router's link) with the row link's styles. */
    readonly asChild?: boolean;
}

/**
 * The link that opens a row, placed in its first cell: its `::after` covers the whole row,
 * so a click anywhere on it follows the link, and keyboard focus rings the whole row
 * (`CanvasText` outline in forced colours). Its name is its own text.
 */
export function TableRowLink({ className, asChild = false, ...props }: TableRowLinkProps) {
    const Component = asChild ? Slot.Root : 'a';

    return (
        <Component
            data-slot="table-row-link"
            className={cn(
                "after:absolute after:inset-0 after:content-['']",
                'font-medium text-foreground no-underline hover:underline',
                'focus-visible:shadow-none',
                'focus-visible:after:shadow-focus focus-visible:after:outline-2 focus-visible:after:outline-transparent',
                'forced-colors:focus-visible:after:outline-3 forced-colors:focus-visible:after:outline-solid forced-colors:focus-visible:after:outline-[color:CanvasText]',
                className,
            )}
            {...props}
        />
    );
}
