import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SkillFile, type ItemVersion, type LibraryItemKind } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Tabs,
    TabsContent,
    TabsList,
    TabsTrigger,
} from '@landed/design-system';
import { ApiError, TranslatedMarkdown, useAnnounce, useApiClient } from '@landed/web-shell';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { versionQueries, versionsPath } from '../api/versions';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';
import { RailCard } from './RailCard';
import { TextDiff } from './TextDiff';
import { sizeInKb } from '../lib/skill-files';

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
                        <DialogBody className="flex flex-col gap-4">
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
                                    <AlertDescription>
                                        {t('versions.restoreFailed')}
                                    </AlertDescription>
                                </Alert>
                            )}
                        </DialogBody>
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

/** The settings written in Markdown: their change also shows as a rendered preview. */
const MARKDOWN_KEYS = new Set(['body', 'instructions']);

/** A Markdown setting's change: the line diff, or the version's text rendered (tabs). */
function DiffOrPreview({
    before,
    after,
    version,
}: {
    readonly before: string;
    readonly after: string;
    readonly version: number;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Tabs defaultValue="diff" className="gap-2">
            <TabsList>
                <TabsTrigger value="diff">{t('versions.diffTab')}</TabsTrigger>
                <TabsTrigger value="preview">{t('versions.previewTab', { version })}</TabsTrigger>
            </TabsList>
            <TabsContent value="diff">
                <TextDiff before={before} after={after} />
            </TabsContent>
            <TabsContent value="preview" className="rounded-box border border-line px-4 py-3">
                {before.trim() === '' ? (
                    <p className="text-muted-foreground">{t('versions.empty')}</p>
                ) : (
                    <TranslatedMarkdown>{before}</TranslatedMarkdown>
                )}
            </TabsContent>
        </Tabs>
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
/** A skill's files from a version, read with the schema; none when they do not read. */
function filesOf(value: unknown): SkillFile[] {
    const parsed = SkillFile.array().safeParse(value ?? []);
    return parsed.success ? parsed.data : [];
}

/**
 * How a skill's files changed between versions, file by file: added, removed, changed (a text
 * file's line diff, a binary file's sizes), and a file made executable or not.
 */
function FilesDiff({ before, after }: { readonly before: unknown; readonly after: unknown }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const old = new Map(filesOf(before).map((file) => [file.path, file]));
    const now = new Map(filesOf(after).map((file) => [file.path, file]));
    const paths = [...new Set([...old.keys(), ...now.keys()])].sort((a, b) => a.localeCompare(b));
    const size = (file: SkillFile) =>
        sizeInKb(file.blob ? file.blob.size : new TextEncoder().encode(file.content).length);
    return (
        <ul className="flex flex-col gap-2">
            {paths.map((path) => {
                const was = old.get(path);
                const is = now.get(path);
                if (was === undefined && is !== undefined) {
                    return (
                        <li key={path} className="flex flex-col gap-1">
                            <span className="flex flex-wrap items-center gap-2 font-mono text-mono-sm">
                                <Badge variant="ok">{t('versions.fileAdded')}</Badge>
                                {path}
                            </span>
                            {is.blob === null && is.content !== '' && (
                                <TextDiff before="" after={is.content} />
                            )}
                        </li>
                    );
                }
                if (is === undefined && was !== undefined) {
                    return (
                        <li
                            key={path}
                            className="flex flex-wrap items-center gap-2 font-mono text-mono-sm"
                        >
                            <Badge variant="err">{t('versions.fileRemoved')}</Badge>
                            {path}
                        </li>
                    );
                }
                if (was === undefined || is === undefined) return null;
                const binary = was.blob !== null || is.blob !== null;
                const contentChanged = binary
                    ? was.blob?.sha256 !== is.blob?.sha256
                    : was.content !== is.content;
                const modeChanged = was.executable !== is.executable;
                if (!contentChanged && !modeChanged) return null;
                return (
                    <li key={path} className="flex flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-2 font-mono text-mono-sm">
                            <Badge variant="warn">{t('versions.fileChanged')}</Badge>
                            {path}
                            {modeChanged && (
                                <span className="font-sans text-small text-muted-foreground">
                                    {is.executable
                                        ? t('versions.madeExecutable')
                                        : t('versions.madeNotExecutable')}
                                </span>
                            )}
                        </span>
                        {contentChanged &&
                            (binary ? (
                                <p className="text-small text-text-2">
                                    {t('versions.binaryChanged', {
                                        before: size(was),
                                        after: size(is),
                                    })}
                                </p>
                            ) : (
                                <TextDiff before={was.content} after={is.content} />
                            ))}
                    </li>
                );
            })}
        </ul>
    );
}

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
                    return (
                        <div key={key} className="flex flex-col gap-1">
                            <span className="text-small font-semibold text-text-2">
                                {label(key)}
                            </span>
                            {key === 'files' ? (
                                <FilesDiff before={before[key]} after={after[key]} />
                            ) : MARKDOWN_KEYS.has(key) ? (
                                <DiffOrPreview before={old} after={now} version={version} />
                            ) : (
                                <TextDiff before={old} after={now} />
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
                                <dd className="font-mono text-mono-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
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
