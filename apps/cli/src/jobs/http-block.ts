import { isSecretValue, type HttpBlock, type HttpOutput, type OutputData } from '@landed/contracts';
import { failedResult, inputText, type BlockResult, type BlockRunContext } from './block-result';
import { evaluateJsonPath } from './json-path';

// Runs an HTTP block: fills its `{input}` placeholders, reads its secret headers from the
// worker's secrets, sends the request with its time limit and retries (network errors and 5xx
// only), picks the output by the status and reads the output's fields with JSONPath.

/** How much of an answer is read, and how much of it is logged. */
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const MAX_LOGGED_BODY = 4_000;

/** Fills `{name}` placeholders with the inputs; `encode` URL-encodes each value. */
function fill(
    text: string,
    inputs: Readonly<Record<string, unknown>>,
    names: ReadonlySet<string>,
    encode: boolean,
): string {
    return text.replace(/\{([a-z][a-z0-9_]*)\}/g, (whole, name: string) => {
        if (!names.has(name)) return whole;
        const value = inputText(inputs[name]);
        return encode ? encodeURIComponent(value) : value;
    });
}

/** The output picked by a status: an exact code first, then its class (`2xx`). */
export function outputForStatus<T extends HttpOutput>(
    outputs: readonly T[],
    status: number,
): T | undefined {
    return (
        outputs.find(({ when }) => when === String(status)) ??
        outputs.find(({ when }) => when === `${String(status)[0]}xx`)
    );
}

/** The output's fields read from the answer; the first field it cannot find is an error. */
export function fieldsOf(
    output: Pick<HttpOutput, 'fields'>,
    body: unknown,
): { data: OutputData } | { error: string } {
    const data: OutputData = {};
    for (const field of output.fields) {
        let value: unknown;
        try {
            value = evaluateJsonPath(body, field.source);
        } catch (error) {
            return {
                error: `${field.name}: ${error instanceof Error ? error.message : String(error)}`,
            };
        }
        if (value === undefined)
            return { error: `${field.name}: nothing at ${field.source} in the answer` };
        data[field.name] = value as OutputData[string];
    }
    return { data };
}

const wait = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
    });

/** Reads at most `MAX_BODY_BYTES` of the answer. */
async function bodyText(response: Response): Promise<string> {
    if (response.body === null) return '';
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.byteLength;
        if (size >= MAX_BODY_BYTES) {
            await reader.cancel();
            break;
        }
    }
    return Buffer.concat(chunks).subarray(0, MAX_BODY_BYTES).toString('utf8');
}

export async function runHttpBlock(
    block: HttpBlock,
    inputs: Readonly<Record<string, unknown>>,
    context: BlockRunContext,
): Promise<BlockResult> {
    const request = block.request;
    const names = new Set(block.inputs.map(({ name }) => name));
    const missing = block.inputs.filter(
        ({ name, required }) => required && inputText(inputs[name]) === '',
    );
    if (missing.length > 0) {
        return failedResult(`Missing input: ${missing.map(({ name }) => name).join(', ')}`);
    }

    const url = fill(request.url, inputs, names, true);
    if (!URL.canParse(url) || !['http:', 'https:'].includes(new URL(url).protocol)) {
        return failedResult(`The URL is not a valid http(s) URL once its inputs are filled in.`);
    }
    const headers = new Headers();
    for (const header of request.headers) {
        if (isSecretValue(header.value)) {
            const secret = context.secrets[header.value.secret];
            if (secret === undefined) {
                return failedResult(
                    `The secret ${header.value.secret} is not set on this worker: run \`landed secret set ${header.value.secret}\` there.`,
                );
            }
            headers.set(header.name, `${header.value.prefix}${secret}`);
        } else {
            headers.set(
                header.name,
                fill(header.value, inputs, names, false).replace(/[\r\n]+/g, ' '),
            );
        }
    }
    const body =
        request.method === 'GET' || request.body === ''
            ? undefined
            : fill(request.body, inputs, names, false);
    if (body !== undefined && !headers.has('content-type')) {
        const trimmed = body.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('['))
            headers.set('content-type', 'application/json');
    }

    const attempts = request.retries + 1;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
        if (context.signal.aborted) return failedResult('The job was stopped.');
        context.status(
            `${request.method} ${url}${attempt > 1 ? ` (try ${attempt} of ${attempts})` : ''}`,
        );
        context.log(
            `→ ${request.method} ${url}${attempt > 1 ? ` (try ${attempt} of ${attempts})` : ''}`,
        );
        const started = Date.now();
        let response: Response;
        let text: string;
        try {
            response = await fetch(url, {
                method: request.method,
                headers,
                body,
                redirect: 'follow',
                signal: AbortSignal.any([
                    context.signal,
                    AbortSignal.timeout(request.timeoutSeconds * 1000),
                ]),
            });
            text = await bodyText(response);
        } catch (error) {
            if (context.signal.aborted) return failedResult('The job was stopped.');
            const timedOut = error instanceof Error && error.name === 'TimeoutError';
            const reason = timedOut
                ? `no answer within ${request.timeoutSeconds} s`
                : networkReason(error);
            context.log(`✗ ${reason}`);
            if (attempt < attempts) {
                await wait(2 ** (attempt - 1) * 1000, context.signal);
                continue;
            }
            return failedResult(timedOut ? `Timed out: ${reason}` : `Network error: ${reason}`, {
                status: '',
            });
        }
        const status = response.status;
        context.log(`← ${status} ${response.statusText} (${Date.now() - started} ms)`);
        if (text !== '') {
            context.log(
                text.length > MAX_LOGGED_BODY
                    ? `${text.slice(0, MAX_LOGGED_BODY)}… (${text.length} characters)`
                    : text,
            );
        }
        if (status >= 500 && attempt < attempts) {
            await wait(2 ** (attempt - 1) * 1000, context.signal);
            continue;
        }
        const output = outputForStatus(block.outputs, status);
        if (output === undefined) {
            return failedResult(
                `HTTP ${status}: no output of the block is picked by this status.`,
                { status: String(status) },
            );
        }
        let json: unknown = text;
        try {
            json = text === '' ? null : JSON.parse(text);
        } catch {
            // Not JSON: only `$` reads it.
        }
        const fields = fieldsOf(output, json);
        if ('error' in fields) return failedResult(fields.error, { status: String(status) });
        context.log(`Output: ${output.label}`);
        return { output: output.key, data: fields.data };
    }
    return failedResult('No answer.');
}

function networkReason(error: unknown): string {
    if (!(error instanceof Error)) return String(error);
    const cause: unknown = error.cause;
    if (cause instanceof Error) {
        const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : undefined;
        return code ? `${code} (${cause.message})` : cause.message;
    }
    return error.message;
}
