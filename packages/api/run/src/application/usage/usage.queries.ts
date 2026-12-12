import type { Clock } from '@landed/kernel';
import {
    CLAUDE_PRICES_AS_OF,
    USAGE_RANGE_DAYS,
    UsageKind,
    type ClaudeTokens,
    type UsageAgentRow,
    type UsageAmounts,
    type UsageAskAiPerson,
    type UsageFilterOption,
    type UsageKpi,
    type UsageLive,
    type UsageLiveQuery,
    type UsageProjectRow,
    type UsageQuery,
    type UsageRunningRun,
    type UsageSeries,
    type UsageSummary,
    type UsageTicketRow,
} from '@landed/contracts';
import { UsageNotFound } from '../../domain/run.errors';
import type { People } from '../../domain/ports/people';
import type { Projects, RunProject } from '../../domain/ports/projects';
import type { UsageFilter, UsageReads } from '../../domain/ports/usage.repository';
import type { Workers } from '../../domain/ports/workers';
import { tokensOf, type UsageRecord } from '../../domain/usage/usage-record';
import { memberOf } from '../access/run-access';
import { usageKindOf } from './record-usage';
import { bucketIndex, bucketStarts, localParts, timeZoneOf } from './usage-time';

export interface UsageDeps {
    readonly reads: UsageReads;
    readonly people: People;
    readonly workers: Workers;
    readonly projects: Projects;
    readonly clock: Clock;
}

/** How many tickets "Most expensive tickets" lists. */
const TOP_TICKETS = 8;
/** How many projects get a colour of their own; the rest share "Other". */
const PROJECT_SLOTS = 3;
/** The kinds in their fixed order, each with its colour slot ("other" is grey). */
const KIND_ORDER: readonly UsageKind[] = UsageKind.options;
/** The model families in their fixed order, each with its colour slot. */
const FAMILIES = ['opus', 'sonnet', 'haiku'] as const;

const filterOf = (query: UsageLiveQuery): UsageFilter => ({
    ...(query.projectId ? { projectId: query.projectId } : {}),
    ...(query.workerId ? { workerId: query.workerId } : {}),
    ...(query.personId ? { personId: query.personId } : {}),
});

/** A model's family (`opus`, `sonnet`, `haiku`), or the model as named when it has none. */
export function modelFamilyOf(model: string | null): string {
    if (model === null || model === '') return 'unknown';
    const lower = model.toLowerCase();
    return FAMILIES.find((family) => lower.includes(family)) ?? model;
}

const familySlot = (family: string): number =>
    (FAMILIES as readonly string[]).indexOf(family) === -1
        ? -1
        : (FAMILIES as readonly string[]).indexOf(family);

const zero = (): UsageAmounts => ({ spendUsd: 0, tokens: null, runs: 0 });

function addTo(amounts: UsageAmounts, spend: number, tokens: number | null, runs: number) {
    return {
        spendUsd: amounts.spendUsd + spend,
        tokens: tokens === null ? amounts.tokens : (amounts.tokens ?? 0) + tokens,
        runs: amounts.runs + runs,
    };
}

/** Rounds money to a hundredth of a cent, so sums do not show float noise. */
const cents = (value: number): number => Math.round(value * 10_000) / 10_000;

/** One record's parts per model: each model's cost and tokens; the run counts for its main model. */
function modelParts(
    record: UsageRecord,
): { family: string; spend: number; tokens: number | null; runs: number }[] {
    const main = modelFamilyOf(record.model);
    if (record.models.length === 0) {
        return [{ family: main, spend: record.costUsd ?? 0, tokens: tokensOf(record), runs: 1 }];
    }
    const parts = new Map<string, { spend: number; tokens: number; runs: number }>();
    const known = record.models.reduce((sum, model) => sum + (model.costUsd ?? 0), 0);
    for (const model of record.models) {
        const family = modelFamilyOf(model.model);
        const part = parts.get(family) ?? { spend: 0, tokens: 0, runs: 0 };
        part.spend += model.costUsd ?? 0;
        part.tokens += tokensOf(model) ?? 0;
        parts.set(family, part);
    }
    // A cost Claude Code did not split by model stays with the main model.
    const rest = Math.max(0, (record.costUsd ?? 0) - known);
    const mainPart = parts.get(main) ?? { spend: 0, tokens: 0, runs: 0 };
    mainPart.spend += rest;
    mainPart.runs = 1;
    parts.set(main, mainPart);
    return [...parts].map(([family, part]) => ({ family, ...part }));
}

/** Builds series from per-bucket contributions, in the given fixed order. */
class SeriesBuilder {
    private readonly byKey = new Map<
        string,
        { label: string; slot: number; points: UsageAmounts[] }
    >();

    constructor(private readonly buckets: number) {}

    add(
        key: string,
        label: string,
        slot: number,
        bucket: number,
        spend: number,
        tokens: number | null,
        runs: number,
    ) {
        let series = this.byKey.get(key);
        if (series === undefined) {
            series = { label, slot, points: Array.from({ length: this.buckets }, zero) };
            this.byKey.set(key, series);
        }
        series.points[bucket] = addTo(series.points[bucket] as UsageAmounts, spend, tokens, runs);
    }

    build(order: (key: string) => number): UsageSeries[] {
        return [...this.byKey]
            .map(([key, series]) => {
                const points = series.points.map((point) => ({
                    ...point,
                    spendUsd: cents(point.spendUsd),
                }));
                const totals = points.reduce(
                    (sum, point) => addTo(sum, point.spendUsd, point.tokens, point.runs),
                    zero(),
                );
                return {
                    key,
                    label: series.label,
                    slot: series.slot,
                    totals: { ...totals, spendUsd: cents(totals.spendUsd) },
                    points,
                };
            })
            .sort((a, b) => order(a.key) - order(b.key) || a.label.localeCompare(b.label));
    }
}

/** What the Usage page reads: totals, series, the heatmap, the tables, and what runs now. */
export class UsageQueries {
    constructor(private readonly deps: UsageDeps) {}

    /** Names people: their name kept with their records, else as a member now; '' when gone. */
    private async namesOf(
        workspaceId: string,
        people: readonly { personId: string; personName: string | null }[],
    ): Promise<Map<string, string>> {
        const names = new Map<string, string>();
        await Promise.all(
            people.map(async ({ personId, personName }) => {
                const name =
                    personName ?? (await this.deps.people.memberName(personId, workspaceId));
                names.set(personId, name ?? '');
            }),
        );
        return names;
    }

    async summary(input: {
        userId: string;
        workspaceId: string;
        query: UsageQuery;
    }): Promise<UsageSummary> {
        const { workspaceId, query } = input;
        await memberOf(this.deps.people, input, () => new UsageNotFound());
        const filter = filterOf(query);
        const timeZone = timeZoneOf(query.tz);
        const now = this.deps.clock.now();
        const hourly = query.range === 'today';
        const starts = bucketStarts(now, USAGE_RANGE_DAYS[query.range], hourly, timeZone);
        const from = starts[0] as Date;
        const previousFrom = new Date(from.getTime() - (now.getTime() - from.getTime()));

        const [records, previous, tokensSince, done, previousDone, projects, workers, people] =
            await Promise.all([
                this.deps.reads.records(workspaceId, filter, from, now),
                this.deps.reads.records(workspaceId, filter, previousFrom, from),
                this.deps.reads.tokensSince(workspaceId),
                this.deps.reads.ticketsDone(workspaceId, filter, from, now),
                this.deps.reads.ticketsDone(workspaceId, filter, previousFrom, from),
                this.deps.projects.list(input.userId, workspaceId),
                this.deps.workers.list(workspaceId),
                this.deps.reads.people(workspaceId),
            ]);
        const names = await this.namesOf(workspaceId, people);
        const projectById = new Map(projects.map((project) => [project.id, project]));
        // Projects keep their colour by their place among the workspace's projects, by name.
        const projectSlot = new Map(
            [...projects]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((project, index) => [project.id, index < PROJECT_SLOTS ? index : -1]),
        );

        const n = starts.length;
        const spendSpark = new Array<number>(n).fill(0);
        const tokenSpark = new Array<number>(n).fill(0);
        const runSpark = new Array<number>(n).fill(0);
        const heatmap = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
        const byModel = new SeriesBuilder(n);
        const byKind = new SeriesBuilder(n);
        const byProjectSeries = new SeriesBuilder(n);
        const tokens: ClaudeTokens = {
            inputTokens: 0,
            outputTokens: 0,
            cacheWriteTokens: 0,
            cacheReadTokens: 0,
        };
        let anyTokens = false;
        let unknownTokenRuns = 0;
        let turns = 0;

        for (const record of records) {
            const bucket = Math.max(0, bucketIndex(starts, record.finishedAt));
            const spend = record.costUsd ?? 0;
            const recordTokens = tokensOf(record);
            spendSpark[bucket] = (spendSpark[bucket] ?? 0) + spend;
            runSpark[bucket] = (runSpark[bucket] ?? 0) + 1;
            turns += record.turns ?? 0;
            if (recordTokens === null) {
                unknownTokenRuns += 1;
            } else {
                anyTokens = true;
                tokenSpark[bucket] = (tokenSpark[bucket] ?? 0) + recordTokens;
                tokens.inputTokens += record.inputTokens ?? 0;
                tokens.outputTokens += record.outputTokens ?? 0;
                tokens.cacheWriteTokens += record.cacheWriteTokens ?? 0;
                tokens.cacheReadTokens += record.cacheReadTokens ?? 0;
            }
            const local = localParts(record.finishedAt, timeZone);
            (heatmap[local.weekday] as number[])[local.hour] =
                ((heatmap[local.weekday] as number[])[local.hour] ?? 0) + spend;

            for (const part of modelParts(record)) {
                const label = part.family === 'unknown' ? '' : part.family;
                byModel.add(
                    part.family,
                    label,
                    familySlot(part.family),
                    bucket,
                    part.spend,
                    part.tokens,
                    part.runs,
                );
            }
            const kindSlot = KIND_ORDER.indexOf(record.kind);
            byKind.add(
                record.kind,
                record.kind,
                kindSlot > 3 ? -1 : kindSlot,
                bucket,
                spend,
                recordTokens,
                1,
            );
            const project =
                record.projectId === null ? undefined : projectById.get(record.projectId);
            const slot = record.projectId === null ? -1 : (projectSlot.get(record.projectId) ?? -1);
            if (project !== undefined && slot !== -1) {
                byProjectSeries.add(project.id, project.name, slot, bucket, spend, recordTokens, 1);
            } else {
                byProjectSeries.add('other', 'other', -1, bucket, spend, recordTokens, 1);
            }
        }

        const sum = (list: readonly UsageRecord[]) =>
            list.reduce((total, record) => total + (record.costUsd ?? 0), 0);
        const knownTokens = (list: readonly UsageRecord[]): number | null => {
            let total: number | null = null;
            for (const record of list) {
                const count = tokensOf(record);
                if (count !== null) total = (total ?? 0) + count;
            }
            return total;
        };
        const totalTokens = anyTokens
            ? tokens.inputTokens +
              tokens.outputTokens +
              tokens.cacheWriteTokens +
              tokens.cacheReadTokens
            : null;

        // Per finished ticket: each done ticket's spend over its life, under the filter.
        const doneIds = [...new Set([...done, ...previousDone].map(({ ticketId }) => ticketId))];
        const ofDone = await this.deps.reads.recordsOfTickets(workspaceId, doneIds, filter);
        const spendOfTicket = new Map<string, number>();
        for (const record of ofDone) {
            if (record.ticketId === null) continue;
            spendOfTicket.set(
                record.ticketId,
                (spendOfTicket.get(record.ticketId) ?? 0) + (record.costUsd ?? 0),
            );
        }
        const perTicket = (list: readonly { ticketId: string }[]): number | null =>
            list.length === 0
                ? null
                : cents(
                      list.reduce(
                          (total, { ticketId }) => total + (spendOfTicket.get(ticketId) ?? 0),
                          0,
                      ) / list.length,
                  );
        // Its sparkline: the average over the tickets done up to each bucket.
        const doneByBucket = Array.from({ length: n }, () => [] as { ticketId: string }[]);
        for (const ticket of done) {
            doneByBucket[Math.max(0, bucketIndex(starts, ticket.finishedAt))]?.push(ticket);
        }
        const perTicketSpark: number[] = [];
        const soFar: { ticketId: string }[] = [];
        for (const list of doneByBucket) {
            soFar.push(...list);
            perTicketSpark.push(perTicket(soFar) ?? 0);
        }

        const kpi = (
            value: number | null,
            previousValue: number | null,
            spark: number[],
        ): UsageKpi => ({
            value,
            previous: previousValue,
            spark: spark.map(cents),
        });

        return {
            range: query.range,
            bucket: hourly ? 'hour' : 'day',
            timeZone,
            buckets: starts.map((start) => start.toISOString()),
            until: now.toISOString(),
            tokensSince: tokensSince?.toISOString() ?? null,
            unknownTokenRuns,
            kpis: {
                spendUsd: kpi(
                    cents(sum(records)),
                    previous.length === 0 ? null : cents(sum(previous)),
                    spendSpark,
                ),
                tokens: kpi(totalTokens, knownTokens(previous), tokenSpark),
                cacheReadShare:
                    totalTokens === null || totalTokens === 0
                        ? null
                        : tokens.cacheReadTokens / totalTokens,
                runs: kpi(records.length, previous.length === 0 ? null : previous.length, runSpark),
                turns,
                perFinishedTicketUsd: kpi(perTicket(done), perTicket(previousDone), perTicketSpark),
                finishedTickets: done.length,
            },
            splits: {
                model: byModel.build((key) => {
                    const slot = familySlot(key);
                    return slot === -1 ? FAMILIES.length + (key === 'unknown' ? 1 : 0) : slot;
                }),
                kind: byKind.build((key) => KIND_ORDER.indexOf(key as UsageKind)),
                project: byProjectSeries.build((key) => {
                    const slot = projectSlot.get(key);
                    return slot === undefined || slot === -1 ? PROJECT_SLOTS : slot;
                }),
            },
            tokens: anyTokens ? tokens : null,
            costBasis: {
                pricesAsOf: CLAUDE_PRICES_AS_OF,
                partialRuns: records.filter((record) => record.partial).length,
                subscriptionRuns: records.filter((record) => record.authMode === 'subscription')
                    .length,
                apiKeyRuns: records.filter((record) => record.authMode === 'apiKey').length,
                claudeCodePricedRuns: records.filter((record) => record.priced === 'claude-code')
                    .length,
            },
            heatmap: heatmap.map((row) => row.map(cents)),
            byProject: this.byProject(records, projectById),
            byAgent: this.byAgent(records),
            askAiByPerson: this.askAiByPerson(records, names),
            topTickets: await this.topTickets(workspaceId, records, projectById),
            filters: {
                projects: [...projects]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map(({ id, name }) => ({ id, name })),
                workers: workers.map(({ id, name }) => ({ id, name })),
                people: [...names]
                    .map(([id, name]): UsageFilterOption => ({ id, name }))
                    .sort((a, b) => a.name.localeCompare(b.name)),
            },
        };
    }

    private byProject(
        records: readonly UsageRecord[],
        projectById: ReadonlyMap<string, RunProject>,
    ): UsageProjectRow[] {
        const rows = new Map<string | null, UsageProjectRow>();
        for (const record of records) {
            const project =
                record.projectId === null ? undefined : projectById.get(record.projectId);
            const id = project?.id ?? null;
            const row = rows.get(id) ?? {
                projectId: id,
                name: project?.name ?? '',
                key: project?.key ?? null,
                tokens: null,
                spendUsd: 0,
                runs: 0,
            };
            const amounts = addTo(row, record.costUsd ?? 0, tokensOf(record), 1);
            rows.set(id, { ...row, ...amounts });
        }
        return [...rows.values()]
            .map((row) => ({ ...row, spendUsd: cents(row.spendUsd) }))
            .sort((a, b) => b.spendUsd - a.spendUsd);
    }

    private byAgent(records: readonly UsageRecord[]): UsageAgentRow[] {
        const rows = new Map<
            string,
            UsageAgentRow & { spendByModel: Map<string, number>; persons: Set<string> }
        >();
        for (const record of records) {
            const agentName =
                record.kind === 'ticketRun' ? (record.agentName ?? record.step ?? '') : null;
            const key = record.kind === 'ticketRun' ? `agent:${agentName}` : record.kind;
            const row = rows.get(key) ?? {
                kind: record.kind,
                agentName,
                model: null,
                runs: 0,
                tokens: null,
                spendUsd: 0,
                people: 0,
                partialRuns: 0,
                spendByModel: new Map<string, number>(),
                persons: new Set<string>(),
            };
            const amounts = addTo(row, record.costUsd ?? 0, tokensOf(record), 1);
            const family = modelFamilyOf(record.model);
            row.spendByModel.set(
                family,
                (row.spendByModel.get(family) ?? 0) + (record.costUsd ?? 0) + 1e-9,
            );
            if (record.personId !== null) row.persons.add(record.personId);
            rows.set(key, {
                ...row,
                ...amounts,
                partialRuns: row.partialRuns + (record.partial ? 1 : 0),
            });
        }
        return [...rows.values()]
            .map(({ spendByModel, persons, ...row }) => ({
                ...row,
                spendUsd: cents(row.spendUsd),
                model: [...spendByModel].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
                people: persons.size,
            }))
            .sort(
                (a, b) =>
                    KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
                    b.spendUsd - a.spendUsd,
            );
    }

    private askAiByPerson(
        records: readonly UsageRecord[],
        names: ReadonlyMap<string, string>,
    ): UsageAskAiPerson[] {
        const rows = new Map<string, UsageAskAiPerson>();
        for (const record of records) {
            if (record.kind !== 'askAi' || record.personId === null) continue;
            const row = rows.get(record.personId) ?? {
                personId: record.personId,
                name: names.get(record.personId) ?? '',
                runs: 0,
                tokens: null,
                spendUsd: 0,
            };
            rows.set(record.personId, {
                ...row,
                ...addTo(row, record.costUsd ?? 0, tokensOf(record), 1),
            });
        }
        return [...rows.values()]
            .map((row) => ({ ...row, spendUsd: cents(row.spendUsd) }))
            .sort((a, b) => b.spendUsd - a.spendUsd);
    }

    private async topTickets(
        workspaceId: string,
        records: readonly UsageRecord[],
        projectById: ReadonlyMap<string, RunProject>,
    ): Promise<UsageTicketRow[]> {
        const byTicket = new Map<string, UsageAmounts & { partialRuns: number }>();
        for (const record of records) {
            if (record.ticketId === null || record.kind !== 'ticketRun') continue;
            const row = byTicket.get(record.ticketId) ?? { ...zero(), partialRuns: 0 };
            byTicket.set(record.ticketId, {
                ...addTo(row, record.costUsd ?? 0, tokensOf(record), 1),
                partialRuns: row.partialRuns + (record.partial ? 1 : 0),
            });
        }
        const top = [...byTicket]
            .sort((a, b) => b[1].spendUsd - a[1].spendUsd)
            .slice(0, TOP_TICKETS);
        const tickets = await this.deps.reads.tickets(
            workspaceId,
            top.map(([id]) => id),
        );
        const ticketById = new Map(tickets.map((ticket) => [ticket.id, ticket]));
        return top.flatMap(([id, amounts]) => {
            const ticket = ticketById.get(id);
            if (ticket === undefined) return [];
            return [
                {
                    ticketId: id,
                    projectId: ticket.projectId,
                    projectName: projectById.get(ticket.projectId)?.name ?? '',
                    number: ticket.number,
                    key: ticket.key,
                    title: ticket.title,
                    status: ticket.status,
                    ...amounts,
                    spendUsd: cents(amounts.spendUsd),
                },
            ];
        });
    }

    async live(input: {
        userId: string;
        workspaceId: string;
        query: UsageLiveQuery;
    }): Promise<UsageLive> {
        const { workspaceId } = input;
        await memberOf(this.deps.people, input, () => new UsageNotFound());
        const filter = filterOf(input.query);
        const now = this.deps.clock.now();
        const from = new Date(now.getTime() - 60 * 60_000);
        const [records, running, workers] = await Promise.all([
            this.deps.reads.records(workspaceId, filter, from, now),
            this.deps.reads.running(workspaceId),
            this.deps.workers.list(workspaceId),
        ]);
        const minutes = new Array<number>(60).fill(0);
        for (const record of records) {
            const index = Math.min(
                59,
                Math.floor((record.finishedAt.getTime() - from.getTime()) / 60_000),
            );
            minutes[index] = (minutes[index] ?? 0) + (record.costUsd ?? 0);
        }
        const workerName = new Map(workers.map(({ id, name }) => [id, name]));
        const shown = running.filter((job) => {
            const projectId = job.ticket?.projectId ?? job.payload.project?.id ?? null;
            const personId = job.ticket?.createdBy ?? job.personId;
            return (
                (!filter.projectId || projectId === filter.projectId) &&
                (!filter.workerId || job.workerId === filter.workerId) &&
                (!filter.personId || personId === filter.personId)
            );
        });
        const names = await this.namesOf(
            workspaceId,
            [
                ...new Set(
                    shown.flatMap((job) =>
                        job.ticket === null && job.personId !== null ? [job.personId] : [],
                    ),
                ),
            ].map((personId) => ({ personId, personName: null })),
        );
        const runs: UsageRunningRun[] = shown.map((job) => {
            const live = job.liveUsage;
            const kind = usageKindOf(
                {
                    kind: job.payload.kind,
                    testRun: job.payload.testRun,
                    write: job.payload.writeModel !== null,
                },
                job.ticket !== null,
            );
            return {
                jobId: job.jobId,
                kind,
                ticket:
                    job.ticket === null
                        ? null
                        : {
                              projectId: job.ticket.projectId,
                              number: job.ticket.number,
                              key: job.ticket.key,
                              title: job.ticket.title,
                          },
                agentName:
                    kind === 'ticketRun' || kind === 'testRun'
                        ? (job.payload.agentName ?? job.payload.node.title)
                        : null,
                personName:
                    job.ticket?.createdByName ??
                    (job.personId === null ? null : (names.get(job.personId) ?? null)),
                model:
                    live?.model ??
                    job.payload.agentModel ??
                    job.payload.chatModel ??
                    job.payload.writeModel,
                workerName: job.workerId === null ? null : (workerName.get(job.workerId) ?? null),
                startedAt: job.startedAt.toISOString(),
                tokens:
                    live === null
                        ? null
                        : live.inputTokens +
                          live.outputTokens +
                          live.cacheWriteTokens +
                          live.cacheReadTokens,
                turns: live?.turns ?? null,
                costUsd: live?.costUsd ?? null,
                authMode: live?.authMode ?? null,
            };
        });
        return {
            now: now.toISOString(),
            minutes: minutes.map(cents),
            lastHourSpendUsd: cents(
                records.reduce((total, record) => total + (record.costUsd ?? 0), 0),
            ),
            lastHourRuns: records.length,
            running: runs,
        };
    }

    /** The period's records as CSV, one line each, newest first; never a conversation's text. */
    async exportCsv(input: {
        userId: string;
        workspaceId: string;
        query: UsageQuery;
    }): Promise<string> {
        const { workspaceId, query } = input;
        await memberOf(this.deps.people, input, () => new UsageNotFound());
        const filter = filterOf(query);
        const timeZone = timeZoneOf(query.tz);
        const now = this.deps.clock.now();
        const starts = bucketStarts(
            now,
            USAGE_RANGE_DAYS[query.range],
            query.range === 'today',
            timeZone,
        );
        const [records, projects, workers, people] = await Promise.all([
            this.deps.reads.records(workspaceId, filter, starts[0] as Date, now),
            this.deps.projects.list(input.userId, workspaceId),
            this.deps.workers.list(workspaceId),
            this.deps.reads.people(workspaceId),
        ]);
        const names = await this.namesOf(workspaceId, people);
        const tickets = await this.deps.reads.tickets(workspaceId, [
            ...new Set(records.flatMap(({ ticketId }) => (ticketId === null ? [] : [ticketId]))),
        ]);
        const ticketKey = new Map(tickets.map((ticket) => [ticket.id, ticket.key]));
        const projectName = new Map(projects.map((project) => [project.id, project.name]));
        const workerName = new Map(workers.map((worker) => [worker.id, worker.name]));
        const header = [
            'finished_at',
            'started_at',
            'kind',
            'project',
            'ticket',
            'step',
            'agent',
            'worker',
            'person',
            'model',
            'input_tokens',
            'output_tokens',
            'cache_write_tokens',
            'cache_read_tokens',
            'cost_usd',
            'priced',
            'claude_code_cost_usd',
            'partial',
            'auth_mode',
            'turns',
        ];
        const lines = [...records]
            .sort((a, b) => b.finishedAt.getTime() - a.finishedAt.getTime())
            .map((record) =>
                [
                    record.finishedAt.toISOString(),
                    record.startedAt.toISOString(),
                    record.kind,
                    record.projectId === null ? '' : (projectName.get(record.projectId) ?? ''),
                    record.ticketId === null ? '' : (ticketKey.get(record.ticketId) ?? ''),
                    record.step ?? '',
                    record.agentName ?? '',
                    record.workerId === null ? '' : (workerName.get(record.workerId) ?? ''),
                    record.personId === null ? '' : (names.get(record.personId) ?? ''),
                    record.model ?? '',
                    record.inputTokens ?? '',
                    record.outputTokens ?? '',
                    record.cacheWriteTokens ?? '',
                    record.cacheReadTokens ?? '',
                    record.costUsd ?? '',
                    record.priced ?? '',
                    record.claudeCodeCostUsd ?? '',
                    record.partial ? 'yes' : '',
                    record.authMode ?? '',
                    record.turns ?? '',
                ]
                    .map(csvCell)
                    .join(','),
            );
        return `${[header.join(','), ...lines].join('\r\n')}\r\n`;
    }
}

/**
 * One CSV cell: quoted when it holds a comma, a quote or a line break; a text that a
 * spreadsheet would read as a formula starts with a quote mark.
 */
function csvCell(value: string | number): string {
    if (typeof value === 'number') return String(value);
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
