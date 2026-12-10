import type { BlockKind } from '@landed/contracts';
import { Input } from '@landed/design-system';
import { CircleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { outputKeyOf, type BlockErrors, type OutputDraft } from '../model/block-draft';
import { AddButton } from './AddButton';
import { RemoveButton } from './RemoveButton';

export interface OutputsFieldProps {
    readonly kind: BlockKind;
    readonly outputs: readonly OutputDraft[];
    readonly onChange: (outputs: OutputDraft[]) => void;
    readonly readOnly: boolean;
    readonly errors: BlockErrors;
}

/** The dot before each output's name, by its place; the built-in Failed one is `err`. */
const DOTS = ['bg-ok', 'bg-primary', 'bg-warn', 'bg-muted'] as const;

/**
 * A block's outputs, one card each: its name and the status (HTTP) or exit code (script) that
 * picks it, then its fields — a name and where its value comes from (a JSONPath into the
 * answer, or a key of the JSON the script wrote) — and "+ Add field". Then the built-in
 * Failed output, read-only, and "+ Add output".
 */
export function OutputsField({ kind, outputs, onChange, readOnly, errors }: OutputsFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const http = kind === 'http';
    const mcp = kind === 'mcp';
    /** HTTP and MCP blocks read fields by JSONPath; scripts by a key of their JSON. */
    const jsonPath = http || mcp;

    function change(index: number, output: OutputDraft): void {
        onChange(outputs.map((one, at) => (at === index ? output : one)));
    }

    function add(): void {
        const label = t('block.newOutput', { count: outputs.length + 1 });
        onChange([
            ...outputs,
            { key: outputKeyOf(label), label, when: http ? '4xx' : '1', fields: [] },
        ]);
    }

    return (
        <div className="flex flex-col gap-3">
            {outputs.map((output, index) => {
                const headError =
                    errors[`outputs.${index}.label`] ??
                    errors[`outputs.${index}.key`] ??
                    errors[`outputs.${index}.when`];
                return (
                    <section
                        key={index}
                        aria-label={output.label}
                        className="overflow-hidden rounded-box border border-line bg-background shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
                    >
                        <div className="flex flex-wrap items-center gap-2.5 px-3.5 py-2.5">
                            <span
                                aria-hidden="true"
                                className={`size-2 flex-none rounded-full ${DOTS[index % DOTS.length]}`}
                            />
                            <Input
                                aria-label={t('block.outputLabelOf', { index: index + 1 })}
                                aria-invalid={errors[`outputs.${index}.label`] ? true : undefined}
                                value={output.label}
                                readOnly={readOnly}
                                autoComplete="off"
                                className="w-44 font-semibold"
                                onChange={(event) =>
                                    change(index, {
                                        ...output,
                                        label: event.target.value,
                                        key: outputKeyOf(event.target.value),
                                    })
                                }
                            />
                            {mcp ? (
                                <span className="text-small text-muted-foreground">
                                    {t('mcp.whenOk')}
                                </span>
                            ) : (
                                <label className="flex items-center gap-2 text-small text-muted-foreground">
                                    {http ? t('block.whenStatus') : t('block.whenExit')}
                                    <Input
                                        aria-invalid={
                                            errors[`outputs.${index}.when`] ? true : undefined
                                        }
                                        value={output.when}
                                        readOnly={readOnly}
                                        autoComplete="off"
                                        spellCheck={false}
                                        placeholder={http ? '2xx' : '0'}
                                        className="w-20 font-mono"
                                        onChange={(event) =>
                                            change(index, { ...output, when: event.target.value })
                                        }
                                    />
                                </label>
                            )}
                            <span className="flex-1" />
                            {!readOnly && !mcp && (
                                <RemoveButton
                                    label={t('remove', { name: output.label })}
                                    onClick={() =>
                                        onChange(outputs.filter((_, at) => at !== index))
                                    }
                                />
                            )}
                            {headError && <FieldError message={headError} />}
                        </div>
                        {(output.fields.length > 0 || !readOnly) && (
                            <div className="flex flex-col gap-1.5 border-t border-line px-3.5 py-2.5">
                                {output.fields.length > 0 && (
                                    <ul
                                        aria-label={t('block.fieldsOf', { name: output.label })}
                                        className="flex flex-col gap-1.5"
                                    >
                                        {output.fields.map((field, at) => {
                                            const fieldError =
                                                errors[`outputs.${index}.fields.${at}.name`] ??
                                                errors[`outputs.${index}.fields.${at}.source`];
                                            return (
                                                <li
                                                    key={at}
                                                    className="grid items-center gap-x-2.5 gap-y-1 sm:grid-cols-[10rem_auto_minmax(0,1fr)_2rem]"
                                                >
                                                    <Input
                                                        aria-label={t('block.fieldNameOf', {
                                                            index: at + 1,
                                                            output: output.label,
                                                        })}
                                                        value={field.name}
                                                        readOnly={readOnly}
                                                        autoComplete="off"
                                                        spellCheck={false}
                                                        className="bg-surface font-mono"
                                                        onChange={(event) =>
                                                            change(index, {
                                                                ...output,
                                                                fields: output.fields.map(
                                                                    (one, i) =>
                                                                        i === at
                                                                            ? {
                                                                                  ...one,
                                                                                  name: event.target
                                                                                      .value,
                                                                              }
                                                                            : one,
                                                                ),
                                                            })
                                                        }
                                                    />
                                                    <span
                                                        aria-hidden="true"
                                                        className="hidden text-muted-foreground sm:inline"
                                                    >
                                                        ←
                                                    </span>
                                                    <Input
                                                        aria-label={t(
                                                            jsonPath
                                                                ? 'block.fieldPathOf'
                                                                : 'block.fieldKeyOf',
                                                            { name: field.name },
                                                        )}
                                                        value={field.source}
                                                        readOnly={readOnly}
                                                        autoComplete="off"
                                                        spellCheck={false}
                                                        placeholder={jsonPath ? '$.id' : 'id'}
                                                        className="font-mono"
                                                        onChange={(event) =>
                                                            change(index, {
                                                                ...output,
                                                                fields: output.fields.map(
                                                                    (one, i) =>
                                                                        i === at
                                                                            ? {
                                                                                  ...one,
                                                                                  source: event
                                                                                      .target.value,
                                                                              }
                                                                            : one,
                                                                ),
                                                            })
                                                        }
                                                    />
                                                    {!readOnly && (
                                                        <RemoveButton
                                                            label={t('remove', {
                                                                name: field.name,
                                                            })}
                                                            onClick={() =>
                                                                change(index, {
                                                                    ...output,
                                                                    fields: output.fields.filter(
                                                                        (_, i) => i !== at,
                                                                    ),
                                                                })
                                                            }
                                                        />
                                                    )}
                                                    {fieldError && (
                                                        <FieldError message={fieldError} />
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                                {!readOnly && (
                                    <AddButton
                                        label={t('block.addField')}
                                        onClick={() =>
                                            change(index, {
                                                ...output,
                                                fields: [
                                                    ...output.fields,
                                                    {
                                                        name: `field_${output.fields.length + 1}`,
                                                        source: jsonPath ? '$.' : '',
                                                    },
                                                ],
                                            })
                                        }
                                    />
                                )}
                            </div>
                        )}
                    </section>
                );
            })}

            <section
                aria-label={t('block.failed')}
                className="overflow-hidden rounded-box border border-line bg-background"
            >
                <div className="flex flex-wrap items-center gap-2.5 px-3.5 py-2.5">
                    <span aria-hidden="true" className="size-2 flex-none rounded-full bg-err" />
                    <span className="font-semibold">{t('block.failed')}</span>
                    <span className="text-small text-muted-foreground">
                        {http
                            ? t('block.failedHttp')
                            : mcp
                              ? t('mcp.failed')
                              : t('block.failedScript')}
                    </span>
                    <span className="flex-1" />
                    <span className="text-small text-muted-foreground">{t('block.builtIn')}</span>
                </div>
                <dl className="flex flex-col gap-1.5 border-t border-line px-3.5 py-2.5">
                    {(http
                        ? [
                              ['status', t('block.failedStatus')],
                              ['error', t('block.failedError')],
                          ]
                        : mcp
                          ? [['error', t('mcp.failedError')]]
                          : [['log', t('block.failedLog')]]
                    ).map(([name, source]) => (
                        <div key={name} className="flex items-center gap-2.5">
                            <dt className="w-40 rounded-ctl bg-surface px-3 py-1.5 font-mono text-mono-sm">
                                {name}
                            </dt>
                            <dd className="font-mono text-mono-sm text-text-2">
                                <span aria-hidden="true">← </span>
                                {source}
                            </dd>
                        </div>
                    ))}
                </dl>
            </section>
            {!readOnly && !mcp && <AddButton label={t('block.addOutput')} onClick={add} />}
        </div>
    );
}

function FieldError({ message }: { readonly message: string }) {
    return (
        <p
            role="alert"
            className="flex basis-full items-start gap-1.5 text-small text-err-text sm:col-span-4"
        >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            {message}
        </p>
    );
}
