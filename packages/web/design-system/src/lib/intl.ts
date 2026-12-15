// Intl formatters, made once per locale and options. Making one costs far more than formatting
// with it (a tenth of a millisecond or more), and lists format a time or a number per row on
// every render: a run log of a thousand entries made a thousand formatters each time.

type Options = object | undefined;

const made = new Map<string, unknown>();

function cached<T>(kind: string, locale: string | undefined, options: Options, make: () => T): T {
    const key = `${kind}|${locale ?? ''}|${options === undefined ? '' : JSON.stringify(options)}`;
    let formatter = made.get(key) as T | undefined;
    if (formatter === undefined) {
        formatter = make();
        made.set(key, formatter);
    }
    return formatter;
}

/** `new Intl.DateTimeFormat(locale, options)`, made once. */
export function dateTimeFormat(
    locale?: string,
    options?: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
    return cached('date', locale, options, () => new Intl.DateTimeFormat(locale, options));
}

/** `new Intl.RelativeTimeFormat(locale, options)`, made once. */
export function relativeTimeFormat(
    locale?: string,
    options?: Intl.RelativeTimeFormatOptions,
): Intl.RelativeTimeFormat {
    return cached('relative', locale, options, () => new Intl.RelativeTimeFormat(locale, options));
}

/** `new Intl.NumberFormat(locale, options)`, made once. */
export function numberFormat(
    locale?: string,
    options?: Intl.NumberFormatOptions,
): Intl.NumberFormat {
    return cached('number', locale, options, () => new Intl.NumberFormat(locale, options));
}
