import { isSecretValue, type HttpHeader } from '@landed/contracts';
import {
    Button,
    fieldFocusRing,
    focusRingField,
    focusRingInside,
    Input,
} from '@landed/design-system';
import { CircleAlert, Lock, LockOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { BlockErrors } from '../model/block-draft';
import { AddButton } from './AddButton';
import { RemoveButton } from './RemoveButton';

export interface HeadersFieldProps {
    readonly headers: readonly HttpHeader[];
    readonly onChange: (headers: HttpHeader[]) => void;
    readonly readOnly: boolean;
    readonly errors: BlockErrors;
    /** Where the refusals are keyed: `request.headers` (HTTP), `mcp.server.env`… */
    readonly errorPath?: string;
    /** Names the list and its "Add" button: headers, or an MCP server's env variables. */
    readonly what?: 'headers' | 'env';
}

/**
 * An HTTP block's headers: one row each — its name, its value, and remove — then "+ Add
 * header". A value is plain text, or read from a worker secret: then it shows the words before
 * the secret (`Bearer`) and the secret's name with a lock. The lock button switches between
 * the two; switching to a secret drops the typed value, so it never reaches Landed.
 */
export function HeadersField({
    headers,
    onChange,
    readOnly,
    errors,
    errorPath = 'request.headers',
    what = 'headers',
}: HeadersFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);

    function change(index: number, header: HttpHeader): void {
        onChange(headers.map((one, at) => (at === index ? header : one)));
    }

    return (
        <div className="flex flex-col gap-2">
            {headers.length > 0 && (
                <ul
                    aria-label={what === 'env' ? t('mcp.env') : t('block.headers')}
                    className="overflow-hidden rounded-box border border-line"
                >
                    {headers.map((header, index) => {
                        const error =
                            errors[`${errorPath}.${index}.name`] ??
                            errors[`${errorPath}.${index}.value.secret`] ??
                            errors[`${errorPath}.${index}.value`];
                        const secret = isSecretValue(header.value) ? header.value : null;
                        return (
                            <li
                                key={index}
                                className="grid items-center gap-x-3 gap-y-1.5 border-t border-line px-3.5 py-2 first:border-t-0 sm:grid-cols-[11rem_minmax(0,1fr)_auto]"
                            >
                                <Input
                                    aria-label={t(
                                        what === 'env' ? 'mcp.envNameOf' : 'block.headerNameOf',
                                        {
                                            index: index + 1,
                                        },
                                    )}
                                    value={header.name}
                                    readOnly={readOnly}
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="font-mono"
                                    onChange={(event) =>
                                        change(index, { ...header, name: event.target.value })
                                    }
                                />
                                {secret ? (
                                    <div className="flex min-w-0 items-center gap-2">
                                        {/* The words before the secret ("Bearer ") are for
                                            headers; an env variable is the secret itself, so
                                            its prefix box shows only when one was set. */}
                                        {(what === 'headers' || secret.prefix !== '') && (
                                            <Input
                                                aria-label={t('block.headerPrefixOf', {
                                                    name: header.name,
                                                })}
                                                value={secret.prefix}
                                                readOnly={readOnly}
                                                placeholder="Bearer "
                                                autoComplete="off"
                                                spellCheck={false}
                                                className="w-24 font-mono"
                                                onChange={(event) =>
                                                    change(index, {
                                                        ...header,
                                                        value: {
                                                            ...secret,
                                                            prefix: event.target.value,
                                                        },
                                                    })
                                                }
                                            />
                                        )}
                                        <span
                                            {...focusRingField}
                                            className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-ctl border border-warn/40 bg-warn-bg px-2 text-warn-text transition-[border-color] duration-150 ${fieldFocusRing}`}
                                        >
                                            <Lock
                                                aria-hidden="true"
                                                className="size-3.5 flex-none"
                                            />
                                            <input
                                                aria-label={t('block.headerSecretOf', {
                                                    name: header.name,
                                                })}
                                                value={secret.secret}
                                                readOnly={readOnly}
                                                autoComplete="off"
                                                spellCheck={false}
                                                {...focusRingInside}
                                                className="min-h-8 w-full min-w-0 bg-transparent font-mono text-mono-sm text-warn-text outline-none placeholder:text-warn-text/60"
                                                placeholder="API_TOKEN"
                                                onChange={(event) =>
                                                    change(index, {
                                                        ...header,
                                                        value: {
                                                            ...secret,
                                                            secret: event.target.value
                                                                .toUpperCase()
                                                                .replace(/[^A-Z0-9_]/g, '_'),
                                                        },
                                                    })
                                                }
                                            />
                                        </span>
                                    </div>
                                ) : (
                                    <Input
                                        aria-label={t('block.headerValueOf', {
                                            name: header.name,
                                        })}
                                        value={typeof header.value === 'string' ? header.value : ''}
                                        readOnly={readOnly}
                                        autoComplete="off"
                                        spellCheck={false}
                                        className="font-mono"
                                        onChange={(event) =>
                                            change(index, { ...header, value: event.target.value })
                                        }
                                    />
                                )}
                                {!readOnly && (
                                    <div className="flex items-center">
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            aria-pressed={secret !== null}
                                            aria-label={t('block.headerUseSecret', {
                                                name: header.name,
                                            })}
                                            title={t('block.headerUseSecret', {
                                                name: header.name,
                                            })}
                                            className="size-8 p-0 text-muted-foreground"
                                            onClick={() =>
                                                change(index, {
                                                    ...header,
                                                    value: secret
                                                        ? `${secret.prefix}`
                                                        : { secret: '', prefix: '' },
                                                })
                                            }
                                        >
                                            {secret ? (
                                                <Lock aria-hidden="true" />
                                            ) : (
                                                <LockOpen aria-hidden="true" />
                                            )}
                                        </Button>
                                        <RemoveButton
                                            label={t('remove', { name: header.name })}
                                            onClick={() =>
                                                onChange(headers.filter((_, at) => at !== index))
                                            }
                                        />
                                    </div>
                                )}
                                {error && (
                                    <p
                                        role="alert"
                                        className="flex items-start gap-1.5 text-small text-err-text sm:col-span-3"
                                    >
                                        <CircleAlert
                                            aria-hidden="true"
                                            className="mt-0.5 size-3.5 shrink-0"
                                        />
                                        {error}
                                    </p>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {!readOnly && (
                <AddButton
                    label={what === 'env' ? t('mcp.addEnv') : t('block.addHeader')}
                    onClick={() => onChange([...headers, { name: '', value: '' }])}
                />
            )}
        </div>
    );
}
