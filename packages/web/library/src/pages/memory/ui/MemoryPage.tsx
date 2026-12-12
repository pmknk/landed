import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { memoryScopeKey, type Memory, type MemoryStatus } from '@landed/contracts';
import {
    Badge,
    Button,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
    TableRowLink,
} from '@landed/design-system';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Bot, Plus, Search } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
    MemoryIcon,
    MemoryStatusBadge,
    memoryQueries,
    memoryTimeAgo,
    useMemoryScopes,
} from '../../../entities/memory';
import { NewMemoryDialog } from '../../../features/create-memory';
import { useCanEditLibrary } from '../../../shared/lib/useCanEditLibrary';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

const ALL = 'all';
const STATUSES: readonly MemoryStatus[] = ['approved', 'draft', 'outdated'];

export interface MemoryPageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/**
 * `/memory`: the `h1` "Memory", what a memory is and "New memory"; a search of names,
 * descriptions and text, Scope and Status filters and the count; then a row per memory — its
 * name (the link to its editor), description, scope, where it came from, how often agents read
 * it and its status, an outdated one struck through. Titled "Memory – Landed".
 */
export function MemoryPage({ workspaceId }: MemoryPageProps) {
    const { t, i18n } = useTranslation(LIBRARY_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('memories.title'));
    const api = useApiClient();
    const navigate = useNavigate();
    const searchId = useId();
    const scopeLabelId = useId();
    const statusLabelId = useId();
    const reasonId = useId();
    const canEdit = useCanEditLibrary();
    const [creating, setCreating] = useState(false);
    const [query, setQuery] = useState('');
    const [scope, setScope] = useState(ALL);
    const [status, setStatus] = useState(ALL);
    const memories = useQuery(memoryQueries.list(api, workspaceId));
    const scopes = useMemoryScopes(workspaceId);
    const all = memories.data?.memories;
    const needle = query.trim().toLowerCase();
    const shown = (all ?? []).filter(
        (memory) =>
            (scope === ALL || memoryScopeKey(memory.scope) === scope) &&
            (status === ALL || memory.status === status) &&
            (needle === '' ||
                memory.name.includes(needle) ||
                memory.description.toLowerCase().includes(needle) ||
                memory.body.toLowerCase().includes(needle)),
    );
    const drafts = (all ?? []).filter((memory) => memory.status === 'draft').length;

    let content;
    if (all) {
        content =
            all.length === 0 ? (
                <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-3 px-6 py-14 text-center">
                    <MemoryIcon size="lg" />
                    <p className="text-h2">{t('memories.empty.heading')}</p>
                    <p className="max-w-110 text-muted-foreground">{t('memories.empty.text')}</p>
                    {canEdit ? (
                        <Button type="button" size="lg" onClick={() => setCreating(true)}>
                            {t('memories.new')}
                        </Button>
                    ) : (
                        <p className="max-w-110 text-small text-muted-foreground">
                            {t('memories.readOnly')}
                        </p>
                    )}
                </div>
            ) : shown.length === 0 ? (
                <p className="rounded-panel border border-dashed border-line-3 px-6 py-10 text-center text-muted-foreground">
                    {t('memories.noneHere')}
                </p>
            ) : (
                <Table>
                    <TableCaption hidden>{t('memories.caption')}</TableCaption>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-[17%]">{t('memories.col.name')}</TableHead>
                            <TableHead className="w-[26%]">
                                {t('memories.col.description')}
                            </TableHead>
                            <TableHead>{t('memories.col.scope')}</TableHead>
                            <TableHead>{t('memories.col.source')}</TableHead>
                            <TableHead>{t('memories.col.used')}</TableHead>
                            <TableHead>{t('memories.col.status')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {shown.map((memory) => (
                            <MemoryRow
                                key={memory.id}
                                memory={memory}
                                scopeLabel={scopes.labelOf(memory.scope)}
                                locale={i18n.language}
                            />
                        ))}
                    </TableBody>
                </Table>
            );
    } else if (memories.isError) {
        content = <LoadFailed onRetry={() => void memories.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-2">
                <p className="sr-only">{tCommon('pending')}</p>
                <span aria-hidden="true" className="m-skel h-12 rounded-box" />
                <span aria-hidden="true" className="m-skel h-12 rounded-box" />
                <span aria-hidden="true" className="m-skel h-12 rounded-box" />
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1">
                    <h1 className="text-h1 tracking-[-0.015em]">{t('memories.heading')}</h1>
                    <p className="text-muted-foreground">{t('memories.intro')}</p>
                </div>
                <div className="flex items-center gap-3">
                    {!canEdit && (
                        <p id={reasonId} className="max-w-60 text-small text-muted-foreground">
                            {t('memories.readOnly')}
                        </p>
                    )}
                    <Button
                        type="button"
                        disabled={!canEdit}
                        aria-describedby={canEdit ? undefined : reasonId}
                        onClick={() => setCreating(true)}
                    >
                        <Plus aria-hidden="true" strokeWidth={2.2} className="size-3.5!" />
                        {t('memories.new')}
                    </Button>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-56 flex-1 sm:max-w-80">
                    <label htmlFor={searchId} className="sr-only">
                        {t('memories.search')}
                    </label>
                    <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        id={searchId}
                        type="search"
                        value={query}
                        placeholder={t('memories.search')}
                        autoComplete="off"
                        className="ps-8"
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </div>
                <Select value={scope} onValueChange={setScope}>
                    <SelectTrigger aria-labelledby={scopeLabelId} className="w-auto gap-1.5">
                        <span id={scopeLabelId} className="text-muted-foreground">
                            {t('memories.scopeFilter')}
                        </span>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t('memories.all')}</SelectItem>
                        {scopes.options.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                                {option.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Select value={status} onValueChange={setStatus}>
                    <SelectTrigger aria-labelledby={statusLabelId} className="w-auto gap-1.5">
                        <span id={statusLabelId} className="text-muted-foreground">
                            {t('memories.statusFilter')}
                        </span>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value={ALL}>{t('memories.all')}</SelectItem>
                        {STATUSES.map((one) => (
                            <SelectItem key={one} value={one}>
                                {t(`memory.status.${one}`)}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {all && (
                    <p role="status" className="ms-auto text-small text-muted-foreground">
                        {t('memories.count', { count: all.length })}
                        {drafts > 0 && ` · ${t('memories.drafts', { count: drafts })}`}
                    </p>
                )}
            </div>
            {content}
            <p className="text-small text-muted-foreground">
                <Trans
                    t={t}
                    i18nKey="memories.footnote"
                    components={{
                        inbox: (
                            <Link to="/inbox" className="text-link underline underline-offset-3" />
                        ),
                    }}
                />
            </p>
            <NewMemoryDialog
                workspaceId={workspaceId}
                open={creating && canEdit}
                onOpenChange={setCreating}
                onCreated={(memory) =>
                    void navigate({ to: '/memory/$memoryId', params: { memoryId: memory.id } })
                }
            />
        </div>
    );
}

function MemoryRow({
    memory,
    scopeLabel,
    locale,
}: {
    readonly memory: Memory;
    readonly scopeLabel: string;
    readonly locale: string;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const outdated = memory.status === 'outdated';
    const { source, usage } = memory;
    return (
        <TableRow className={outdated ? 'text-muted-foreground' : undefined}>
            <TableCell>
                <TableRowLink asChild>
                    <Link
                        to="/memory/$memoryId"
                        params={{ memoryId: memory.id }}
                        className="font-mono text-mono-sm font-semibold [overflow-wrap:anywhere]"
                    >
                        {outdated ? <s>{memory.name}</s> : memory.name}
                    </Link>
                </TableRowLink>
            </TableCell>
            <TableCell label={t('memories.col.description')}>
                <span className={outdated ? 'text-muted-foreground' : 'text-text-2'}>
                    {memory.description}
                </span>
            </TableCell>
            <TableCell label={t('memories.col.scope')}>
                <Badge>{scopeLabel}</Badge>
            </TableCell>
            <TableCell label={t('memories.col.source')}>
                {source.agentName !== null ? (
                    <span className="flex items-center gap-1.5">
                        <Bot aria-hidden="true" className="size-3.5 flex-none" />
                        {[source.agentName, source.ticketKey].filter(Boolean).join(' · ')}
                    </span>
                ) : (
                    (source.personName ?? '—')
                )}
            </TableCell>
            <TableCell label={t('memories.col.used')}>
                <span className="text-text-2">
                    {usage.tickets > 0 && usage.lastUsedAt
                        ? t('memories.used', {
                              count: usage.tickets,
                              when: memoryTimeAgo(usage.lastUsedAt, locale),
                          })
                        : t('memories.notUsed')}
                </span>
            </TableCell>
            <TableCell label={t('memories.col.status')}>
                <MemoryStatusBadge status={memory.status} />
            </TableCell>
        </TableRow>
    );
}
