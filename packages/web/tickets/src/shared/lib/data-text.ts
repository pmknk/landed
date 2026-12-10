/** A JSON value as a person reads it: text as is, anything else as JSON. */
export function dataText(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (typeof value === 'string') return value;
    return JSON.stringify(value, null, 2);
}
