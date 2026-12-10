import {
    blockScriptDefaults,
    httpRequestDefaults,
    type CreateBlockInput,
    type CurlImport,
} from '@landed/contracts';

/** The names a new block gets, until the person renames it. */
export interface NewBlockNames {
    readonly name: string;
    /** The first output's label and key, e.g. "OK" / `ok`. */
    readonly okLabel: string;
}

/**
 * A new HTTP block: the request a curl command made, with the inputs its placeholders named,
 * or a blank GET; one output for any 2xx answer. Agents may call it.
 */
export function newHttpBlock(names: NewBlockNames, fromCurl: CurlImport | null): CreateBlockInput {
    return {
        kind: 'http',
        name: names.name,
        description: '',
        inputs: fromCurl?.inputs ?? [],
        usableAsTool: true,
        request: fromCurl?.request ?? httpRequestDefaults(),
        outputs: [{ key: 'ok', label: names.okLabel, when: '2xx', fields: [] }],
    };
}

/** A new Bash script block that writes `{}` to `$LANDED_OUTPUT`; exit 0 is its output. */
export function newScriptBlock(names: NewBlockNames, code: string): CreateBlockInput {
    return {
        kind: 'script',
        name: names.name,
        description: '',
        inputs: [],
        usableAsTool: true,
        script: { ...blockScriptDefaults(), code },
        outputs: [{ key: 'ok', label: names.okLabel, when: '0', fields: [] }],
    };
}
