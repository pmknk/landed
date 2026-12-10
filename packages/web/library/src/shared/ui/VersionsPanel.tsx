import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ItemVersion, LibraryItemKind } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@landed/design-system';
import { ApiError, useAnnounce, useApiClient } from '@landed/web-shell';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { versionQueries, versionsPath } from '../api/versions';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';
import { lineDiff } from '../lib/line-diff';
import { RailCard } from './RailCard';

const CONFLICT = 409;

/** What a version holds besides its settings; never compared. */
const META_KEYS = new Set(['id', 'workspaceId', 'version', 'createdAt', 'updatedAt', 'template']);

export interface VersionsPanelProps<T extends { readonly version: number }> {
    readonly workspaceId: string;
    readonly kind: LibraryItemKind;
    readonly itemId: string;
    /** The item as it is saved now. */
    readonly current: T;
    /** Reads the item a restore answers with. */
    readonly schema: z.ZodType<T>;
    readonly canRestore: boolean;
    /** Whether the editor holds changes a restore would replace. */
    readonly dirty: boolean;
    /** The item as the restore saved it. */
    readonly onRestored: (item: T) => void;
}

/**
 * "Versions" in an editor's rail: every saved version with who saved it and when, the current
 * one marked. "View" opens a version read-only, with what differs from the current version
 * field by field (text as a line diff), and "Restore this version", which saves it as the
 * next version.
 */
export function VersionsPanel<T extends { readonly version: number }>({
    workspaceId,
    kind,
    itemId,
    current,
    schema,
    canRestore,
    dirty,
    onRestored,
}: VersionsPanelProps<T>) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const announce = useAnnounce();
    const query = versionQueries.list(api, workspaceId, kind, itemId);
    const versions = useQuery({ ...query, enabled: current.version > 0 });
    const [viewing, setViewing] = useState<ItemVersion | null>(null);
    const [conflict, setConflict] = useState(false);
    const restore = useMutation({
        mutationFn: (version: number) =>
            api.post(
                `${versionsPath(workspaceId, kind, itemId)}/${version}/restore`,
                { version: current.version },
                schema,
            ),
        onSuccess: (item, version) => {
            void queryClient.invalidateQueries({ queryKey: query.queryKey });
            setViewing(null);
            onRestored(item);
            announce(t('versions.restored', { version, next: item.version }), {
                snackbar: 'ok',
            });
        },
        onError: (error) => setConflict(error instanceof ApiError && error.status === CONFLICT),
    });
    const when = (iso: string) =>
        new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
    const list = versions.data?.versions ?? [];

    return (
        <RailCard title={t('versions.heading')}>
            {versions.isPending && current.version > 0 && (
                <span aria-hidden="true" className="m-skel h-16 w-full rounded-box" />
            )}
            {versions.isError && (
                <p className="text-small text-err-text">{t('versions.loadFailed')}</p>
            )}
            {versions.data && list.length === 0 && (
                <p className="text-small text-muted-foreground">{t('versions.none')}</p>
            )}
            {list.length > 0 && (
                <ol className="flex flex-col">
                    {list.map((entry) => {
                        const isCurrent = entry.version === current.version;
                        return (
                            <li
                                key={entry.version}
                                className="flex items-center gap-2 border-t border-line py-2 first:border-t-0 first:pt-0"
                            >
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="flex items-center gap-1.5 font-semibold">
                                        {t('versions.version', { version: entry.version })}
                                        {isCurrent && (
                                            <Badge variant="ok">{t('versions.current')}</Badge>
                                        )}
                                    </span>
                                    <span className="truncate text-small text-muted-foreground">
                                        {[
                                            entry.savedByName ?? t('versions.someone'),
                                            when(entry.savedAt),
                                        ].join(' · ')}
                                    </span>
                                </span>
                                {!isCurrent && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-label={t('versions.viewVersion', {
                                            version: entry.version,
                                        })}
                                        onClick={() => {
                                            setConflict(false);
                                            setViewing(entry);
                                        }}
                                    >
                                        {t('versions.view')}
                                    </Button>
                                )}
                            </li>
                        );
                    })}
                </ol>
            )}

            <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
                {viewing && (
                    <DialogContent closeLabel={t('close')} className="max-w-[52rem]">
                        <DialogHeader>
                            <DialogTitle>
                                {t('versions.viewing', { version: viewing.version })}
                            </DialogTitle>
                            <DialogDescription>
                                {t('versions.savedBy', {
                                    name: viewing.savedByName ?? t('versions.someone'),
                                    when: when(viewing.savedAt),
                                })}
                            </DialogDescription>
                        </DialogHeader>
                        <VersionDiff
                            before={viewing.snapshot}
                            after={current as unknown as Record<string, unknown>}
                            version={viewing.version}
                            currentVersion={current.version}
                        />
                        {conflict && (
                            <Alert variant="warn">
                                <AlertDescription>{t('versions.conflict')}</AlertDescription>
                            </Alert>
                        )}
                        {restore.isError && !conflict && (
                            <Alert variant="err">
                                <AlertDescription>{t('versions.restoreFailed')}</AlertDescription>
                            </Alert>
                        )}
                        <DialogFooter>
                            {dirty && canRestore && (
                                <p className="me-auto text-small text-warn-text">
                                    {t('versions.dirty')}
                                </p>
                            )}
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={() => setViewing(null)}
                            >
                                {t('close')}
                            </Button>
                            {canRestore && (
                                <Button
                                    type="button"
                                    disabled={restore.isPending}
                                    onClick={() => restore.mutate(viewing.version)}
                                >
                                    {t('versions.restore')}
                                </Button>
                            )}
                        </DialogFooter>
                    </DialogContent>
                )}
            </Dialog>
        </RailCard>
    );
}

/** A value with its objects' keys in one order, as the database may keep them in another. */
function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(
            Object.keys(value)
                .sort()
                .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        );
    }
    return value;
}

/** A setting's value as text, to compare and show: text as it is, the rest as JSON. */
function textOf(value: unknown): string {
    if (value === undefined || value === null) return '';
    if (typeof value === 'string') return value;
    return JSON.stringify(canonical(value), null, 2);
}

/**
 * What differs between a version and the current one, setting by setting: a one-line value
 * as old → new, anything longer as a line diff. Then the version's other settings, read-only.
 */
function VersionDiff({
    before,
    after,
    version,
    currentVersion,
}: {
    readonly before: Record<string, unknown>;
    readonly after: Record<string, unknown>;
    readonly version: number;
    readonly currentVersion: number;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const keys = [...new Set([...Object.keys(after), ...Object.keys(before)])].filter(
        (key) => !META_KEYS.has(key),
    );
    const changed = keys.filter((key) => textOf(before[key]) !== textOf(after[key]));
    const same = keys.filter((key) => !changed.includes(key));
    const label = (key: string) => t(`versions.fields.${key}`, { defaultValue: key });

    return (
        <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-2">
                <h3 className="text-body font-semibold">
                    {t('versions.changes', { version, current: currentVersion })}
                </h3>
                {changed.length === 0 && (
                    <p className="text-small text-muted-foreground">{t('versions.noChanges')}</p>
                )}
                {changed.map((key) => {
                    const old = textOf(before[key]);
                    const now = textOf(after[key]);
                    const oneLine = !old.includes('\n') && !now.includes('\n');
                    return (
                        <div key={key} className="flex flex-col gap-1">
                            <span className="text-small font-semibold text-text-2">
                                {label(key)}
                            </span>
                            {oneLine ? (
                                <p className="flex flex-wrap items-center gap-1.5 font-mono text-mono-sm">
                                    <del className="rounded-[4px] bg-err-bg px-1 text-err-text">
                                        {old || t('versions.empty')}
                                    </del>
                                    <span aria-hidden="true">→</span>
                                    <span className="sr-only">{t('versions.becomes')}</span>
                                    <ins className="rounded-[4px] bg-ok-bg px-1 text-ok-text no-underline">
                                        {now || t('versions.empty')}
                                    </ins>
                                </p>
                            ) : (
                                <pre className="max-h-72 overflow-auto rounded-box border border-line bg-surface py-1.5 font-mono text-mono-sm">
                                    {lineDiff(old, now).map((line, index) => (
                                        <div
                                            key={index}
                                            className={`px-2 whitespace-pre-wrap ${
                                                line.kind === 'removed'
                                                    ? 'bg-err-bg text-err-text'
                                                    : line.kind === 'added'
                                                      ? 'bg-ok-bg text-ok-text'
                                                      : 'text-text-2'
                                            }`}
                                        >
                                            <span aria-hidden="true" className="me-2 select-none">
                                                {line.kind === 'removed'
                                                    ? '−'
                                                    : line.kind === 'added'
                                                      ? '+'
                                                      : ' '}
                                            </span>
                                            <span className="sr-only">
                                                {line.kind === 'same'
                                                    ? ''
                                                    : t(`versions.line.${line.kind}`)}
                                            </span>
                                            {line.text || ' '}
                                        </div>
                                    ))}
                                </pre>
                            )}
                        </div>
                    );
                })}
            </section>
            {same.length > 0 && (
                <details>
                    <summary className="cursor-pointer text-small text-link">
                        {t('versions.sameSettings', { count: same.length, version })}
                    </summary>
                    <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
                        {same.map((key) => (
                            <div key={key} className="contents">
                                <dt className="text-small text-muted-foreground">{label(key)}</dt>
                                <dd className="max-h-40 overflow-auto font-mono text-mono-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                                    {textOf(before[key]) || t('versions.empty')}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </details>
            )}
        </div>
    );
}
