import { useQuery } from '@tanstack/react-query';
import type { UsageFilterOption, UsageRange } from '@landed/contracts';
import {
    buttonVariants,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { COMMON_NAMESPACE, LoadFailed, useApiClient, useDocumentTitle } from '@landed/web-shell';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usageCsvUrl, usageQueries, type UsageFilters } from '../../../entities/usage';
import { USAGE_NAMESPACE } from '../../../shared/i18n/usage-messages';
import { useNow } from '../../../shared/lib/useNow';
import { UsageChart } from '../../../widgets/usage-chart';
import { UsageHeatmap } from '../../../widgets/usage-heatmap';
import { UsageKpis } from '../../../widgets/usage-kpis';
import { RunningNow } from '../../../widgets/usage-live';
import { UsageTables } from '../../../widgets/usage-tables';
import { UsageTokens } from '../../../widgets/usage-tokens';

/** The Select value of "all" (an item's value cannot be empty). */
const ALL = 'all';

const RANGES: readonly UsageRange[] = ['today', '7d', '30d', '90d'];

export interface UsagePageProps {
    /** The shown workspace's id. */
    readonly workspaceId: string;
}

/** "Live · updated 3 s ago": its own component, so its every-second tick redraws only itself. */
function LivePill({ updatedAt }: { readonly updatedAt: number }) {
    const { t } = useTranslation(USAGE_NAMESPACE);
    const now = useNow(1000);
    const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
    let ago: string;
    if (updatedAt === 0 || seconds < 2) ago = t('live.justNow');
    else if (seconds < 60) ago = t('live.secondsAgo', { count: seconds });
    else ago = t('live.minutesAgo', { count: Math.floor(seconds / 60) });
    return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-ok-line bg-ok-bg px-2 py-0.5 text-small font-medium text-ok-text">
            <span aria-hidden="true" className="relative flex size-2">
                <span className="m-pulse absolute inset-0 rounded-full bg-ok" />
                <span className="relative size-2 rounded-full bg-ok" />
            </span>
            {t('live.pill', { ago })}
        </span>
    );
}

/** One filter's Select: "Project  All projects", the label part of the button's name. */
function FilterSelect({
    label,
    allLabel,
    value,
    options,
    onChange,
}: {
    readonly label: string;
    readonly allLabel: string;
    readonly value: string | null;
    readonly options: readonly UsageFilterOption[];
    readonly onChange: (value: string | null) => void;
}) {
    const { t } = useTranslation(USAGE_NAMESPACE);
    return (
        <Select value={value ?? ALL} onValueChange={(next) => onChange(next === ALL ? null : next)}>
            <SelectTrigger inputSize="sm" className="w-auto min-w-[10.5rem] gap-3">
                <span className="flex min-w-0 items-baseline gap-2">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="min-w-0 truncate font-medium">
                        <SelectValue />
                    </span>
                </span>
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={ALL}>{allLabel}</SelectItem>
                {options.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                        {option.name || t('filters.someone')}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/**
 * `/usage`: what Claude has spent on the workspace's workers. The `h1` with a "Live" pill and
 * the note that numbers come from Claude Code (API-equivalent on a subscription); one row of
 * filters (period, project, worker, person) and "Export CSV"; five totals; the stacked chart;
 * where the tokens go beside what is running now; when Claude works; and the tables. The
 * summary is read every 30 s and on focus, the live part every 5 s; both keep the last answer
 * on screen while a new one loads, so only the very first load shows placeholders.
 */
export function UsagePage({ workspaceId }: UsagePageProps) {
    const { t, i18n } = useTranslation(USAGE_NAMESPACE);
    const { t: tCommon } = useTranslation(COMMON_NAMESPACE);
    useDocumentTitle(t('title'));
    const api = useApiClient();
    const [filters, setFilters] = useState<UsageFilters>({
        range: '30d',
        projectId: null,
        workerId: null,
        personId: null,
    });
    const summaryQuery = useQuery(usageQueries.summary(api, workspaceId, filters));
    const liveQuery = useQuery(usageQueries.live(api, workspaceId, filters));
    const summary = summaryQuery.data;
    const live = liveQuery.data;
    const updatedAt = Math.max(summaryQuery.dataUpdatedAt, liveQuery.dataUpdatedAt);
    const set = (patch: Partial<UsageFilters>) =>
        setFilters((current) => ({ ...current, ...patch }));

    let content;
    if (summary) {
        content = (
            <>
                <UsageKpis summary={summary} live={live} />
                <UsageChart summary={summary} />
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-4">
                    <UsageTokens summary={summary} />
                    <RunningNow live={live} />
                </div>
                <UsageHeatmap summary={summary} />
                <UsageTables summary={summary} />
            </>
        );
    } else if (summaryQuery.isError) {
        content = <LoadFailed onRetry={() => void summaryQuery.refetch()} />;
    } else {
        content = (
            <div aria-busy="true" className="flex flex-col gap-4">
                <p className="sr-only">{tCommon('pending')}</p>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3">
                    {[0, 1, 2, 3, 4].map((key) => (
                        <span
                            key={key}
                            aria-hidden="true"
                            className="m-skel h-[9.5rem] rounded-box"
                        />
                    ))}
                </div>
                <span aria-hidden="true" className="m-skel h-[25rem] rounded-box" />
            </div>
        );
    }

    const tokensSince = summary?.tokensSince;
    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex max-w-[44rem] min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-3">
                        <h1 className="text-h1 tracking-[-0.015em]">{t('heading')}</h1>
                        {summary && <LivePill updatedAt={updatedAt} />}
                    </div>
                    <p className="text-text-2">{t('intro')}</p>
                    {summary && tokensSince && summary.unknownTokenRuns > 0 && (
                        <p className="text-small text-muted-foreground">
                            {t('tokensSince', {
                                date: new Date(tokensSince).toLocaleDateString(i18n.language, {
                                    day: 'numeric',
                                    month: 'short',
                                    year: 'numeric',
                                }),
                                count: summary.unknownTokenRuns,
                            })}
                        </p>
                    )}
                </div>
                <a
                    href={usageCsvUrl(workspaceId, filters)}
                    download
                    className={buttonVariants({
                        variant: 'outline',
                        size: 'sm',
                        className: 'font-medium',
                    })}
                >
                    <Download aria-hidden="true" className="size-4" />
                    {t('filters.export')}
                </a>
            </div>

            <div
                role="group"
                aria-label={t('filters.label')}
                className="flex flex-wrap items-center gap-2"
            >
                <SegmentedControl
                    legend={t('filters.period')}
                    legendHidden
                    value={filters.range}
                    onValueChange={(value) => {
                        const range = RANGES.find((candidate) => candidate === value);
                        if (range) set({ range });
                    }}
                    options={RANGES.map((range) => ({
                        value: range,
                        label:
                            range === 'today'
                                ? t('filters.today')
                                : t('filters.days', { count: Number.parseInt(range, 10) }),
                    }))}
                />
                <FilterSelect
                    label={t('filters.project')}
                    allLabel={t('filters.allProjects')}
                    value={filters.projectId}
                    options={summary?.filters.projects ?? []}
                    onChange={(projectId) => set({ projectId })}
                />
                <FilterSelect
                    label={t('filters.worker')}
                    allLabel={t('filters.allWorkers')}
                    value={filters.workerId}
                    options={summary?.filters.workers ?? []}
                    onChange={(workerId) => set({ workerId })}
                />
                <FilterSelect
                    label={t('filters.person')}
                    allLabel={t('filters.everyone')}
                    value={filters.personId}
                    options={summary?.filters.people ?? []}
                    onChange={(personId) => set({ personId })}
                />
            </div>

            {content}
        </div>
    );
}
