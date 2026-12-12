import {
    CHAT_RUN_LOG_TEXT_LENGTH,
    type NodeRunRecord,
    type RunLogContext,
    type RunLogItem,
    type TicketEarlierRun,
    type TicketReason,
} from '@landed/contracts';

// What Ask AI's run log tools answer, worked out from a ticket's runs and its stored run log:
// entries cut short for reading in pages, a step's inputs and prompt, and a summary of how the
// blocks of many tickets ran. Plain functions over the stored data; no LLM.

/** A ticket's place in the web app, for the links Claude cites. */
export interface TicketPlace {
    readonly projectId: string;
    readonly number: number;
}

/** The Run tab at a step (and an entry), as a path of the web app. */
export const runLink = (place: TicketPlace, runId: string, entryId?: number): string =>
    `/projects/${place.projectId}/tickets/${place.number}?tab=run&step=${runId}${
        entryId === undefined ? '' : `&entry=${entryId}`
    }`;

/** A step's name as Claude reads and writes it: its block's title, `#2` for its second try. */
export const stepLabel = (run: Pick<NodeRunRecord, 'title' | 'attempt'>): string =>
    run.attempt > 1 ? `${run.title} #${run.attempt}` : run.title;

/**
 * The run a step names: its run id, its block id, or its block's title (case aside) with an
 * optional try (`Review code #2`, `Review code try 2`); the latest try when none is given.
 */
export function runOfStep(runs: readonly NodeRunRecord[], step: string): NodeRunRecord | null {
    const wanted = step.trim();
    const byId = runs.find(({ id }) => id === wanted);
    if (byId !== undefined) return byId;
    const match = /^(.*?)\s*(?:#|\btry\s*)(\d+)$/i.exec(wanted);
    const title = (match?.[1] ?? wanted).trim().toLowerCase();
    const attempt = match?.[2] === undefined ? null : Number(match[2]);
    const picked = runs.filter(
        (run) =>
            (run.nodeId === wanted ||
                run.title.toLowerCase() === title ||
                run.title.toLowerCase() === wanted.toLowerCase()) &&
            (attempt === null || run.attempt === attempt),
    );
    return picked.at(-1) ?? null;
}

/** A text cut to `limit` characters: its head (or tail), and how long it was. */
function cut(
    text: string,
    limit: number,
    keep: 'head' | 'tail' = 'head',
): { text: string; truncated?: true; chars?: number } {
    if (text.length <= limit) return { text };
    return {
        text: keep === 'head' ? `${text.slice(0, limit)}…` : `…${text.slice(-limit)}`,
        truncated: true,
        chars: text.length,
    };
}

/** One entry as `get_run_log` shows it: long texts cut, with its id to read it whole. */
export function entryView(
    item: RunLogItem,
    stepOf: ReadonlyMap<string, string>,
    place: TicketPlace,
    limit = CHAT_RUN_LOG_TEXT_LENGTH,
): Record<string, unknown> {
    const base = {
        id: item.id,
        step: stepOf.get(item.runId) ?? null,
        kind: item.entry.kind,
        at: item.entry.at,
    };
    const entry = item.entry;
    let fields: Record<string, unknown>;
    switch (entry.kind) {
        case 'start':
            fields = { agent: entry.agentName, model: entry.model, session: entry.session };
            break;
        case 'message':
            fields = cut(entry.text, limit);
            break;
        case 'toolCall': {
            const input = cut(entry.input, Math.min(limit, 1_000));
            fields = {
                callId: entry.callId,
                tool: entry.tool,
                summary: entry.summary,
                input: input.text,
                ...(input.truncated ? { inputTruncated: true } : {}),
            };
            break;
        }
        case 'toolResult': {
            const text = cut(entry.text, limit);
            fields = {
                callId: entry.callId,
                isError: entry.isError,
                ...text,
                ...(entry.truncated ? { cutByWorker: true, bytes: entry.bytes } : {}),
            };
            break;
        }
        case 'event':
            fields = { event: entry.event };
            break;
        case 'note':
            fields = { level: entry.level, text: entry.text };
            break;
        case 'script': {
            const stdout = cut(entry.stdout, limit, 'tail');
            const stderr = cut(entry.stderr, limit, 'tail');
            fields = {
                name: entry.name,
                command: entry.command,
                exitCode: entry.exitCode,
                durationMs: entry.durationMs,
                stdout: stdout.text,
                stderr: stderr.text,
                stdoutLines: entry.stdoutLines,
                stderrLines: entry.stderrLines,
                ...(stdout.truncated || stderr.truncated ? { truncated: true } : {}),
            };
            break;
        }
        case 'result':
            fields = {
                ok: entry.ok,
                output: entry.output,
                costUsd: entry.costUsd,
                turns: entry.turns,
                message: entry.message,
            };
            break;
        case 'cut':
            fields = { keptEntries: entry.entries, keptBytes: entry.bytes };
            break;
    }
    return { ...base, ...fields, link: runLink(place, item.runId, item.id) };
}

/** A step of the ticket as the run log tools list it. */
export const stepView = (run: NodeRunRecord, place: TicketPlace) => ({
    runId: run.id,
    step: stepLabel(run),
    kind: run.kind,
    status: run.status,
    output: run.output,
    error: run.error,
    costUsd: run.costUsd,
    turns: run.turns,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    hasLog: run.jobId !== null,
    link: runLink(place, run.id),
});

/** A step's context: its inputs (a secret only by name) and a part of its prompt. */
export function contextView(
    context: RunLogContext,
    promptOffset: number,
    promptLength: number,
): Record<string, unknown> {
    const prompt = context.prompt;
    const from = Math.max(0, Math.min(promptOffset, prompt?.length ?? 0));
    const part = prompt === null ? null : prompt.slice(from, from + promptLength);
    return {
        agent: context.agentName,
        model: context.model,
        inputs: context.inputs.map((input) =>
            input.secret
                ? { name: input.name, secret: true }
                : {
                      name: input.name,
                      ...cutJson(input.value, 4_000),
                      ...(input.truncated ? { cutByWorker: true } : {}),
                  },
        ),
        secretsRead: context.secrets,
        prompt: part,
        promptChars: prompt?.length ?? 0,
        promptOffset: from,
        ...(prompt !== null && from + promptLength < prompt.length
            ? { promptMore: true, nextPromptOffset: from + promptLength }
            : {}),
    };
}

/** A JSON value as it is, or as cut text when it is long. */
function cutJson(value: unknown, limit: number): { value: unknown; truncated?: true } {
    const text = JSON.stringify(value) ?? 'null';
    if (text.length <= limit) return { value };
    return { value: `${text.slice(0, limit)}…`, truncated: true };
}

/** A ticket's runs the summary counts: its current run and its earlier ones. */
export interface SummaryTicket {
    readonly key: string;
    readonly status: string;
    readonly reason: TicketReason | null;
    readonly pipelineName: string | null;
    readonly runs: readonly NodeRunRecord[];
    readonly earlierRuns: readonly TicketEarlierRun[];
}

interface BlockTally {
    block: string;
    kind: string;
    pipelines: Set<string>;
    runs: number;
    passed: number;
    failed: number;
    stuck: number;
    stopped: number;
    asked: number;
    reRuns: number;
    maxTry: number;
    cost: number;
    costRuns: number;
    duration: number;
    durationRuns: number;
    checks: Map<string, number>;
    failedTickets: Set<string>;
}

const round = (value: number, places = 4) => Number(value.toFixed(places));

/**
 * How the blocks of these tickets ran: per block, its runs, how they ended, how often an agent
 * asked a person, its failed checks by message, its average cost and time, and how often a loop
 * ran it again; the tickets by status and why they stuck; and the blocks that fail most.
 */
export function summaryOf(tickets: readonly SummaryTicket[]): Record<string, unknown> {
    const blocks = new Map<string, BlockTally>();
    const byStatus: Record<string, number> = {};
    const reasons = new Map<string, { count: number; blocks: Set<string> }>();
    for (const ticket of tickets) {
        byStatus[ticket.status] = (byStatus[ticket.status] ?? 0) + 1;
        if (ticket.reason !== null) {
            const reason = reasons.get(ticket.reason.code) ?? { count: 0, blocks: new Set() };
            reason.count += 1;
            if (ticket.reason.nodeTitle) reason.blocks.add(ticket.reason.nodeTitle);
            reasons.set(ticket.reason.code, reason);
        }
        const runs = [...ticket.earlierRuns.flatMap(({ runs }) => runs), ...ticket.runs];
        for (const run of runs) {
            if (run.kind === 'start' || run.kind === 'done') continue;
            const tally = blocks.get(run.title) ?? {
                block: run.title,
                kind: run.kind,
                pipelines: new Set<string>(),
                runs: 0,
                passed: 0,
                failed: 0,
                stuck: 0,
                stopped: 0,
                asked: 0,
                reRuns: 0,
                maxTry: 0,
                cost: 0,
                costRuns: 0,
                duration: 0,
                durationRuns: 0,
                checks: new Map<string, number>(),
                failedTickets: new Set<string>(),
            };
            if (ticket.pipelineName) tally.pipelines.add(ticket.pipelineName);
            tally.runs += 1;
            if (run.status === 'passed') tally.passed += 1;
            if (run.status === 'failed') tally.failed += 1;
            if (run.status === 'stuck') tally.stuck += 1;
            if (run.status === 'stopped') tally.stopped += 1;
            if (run.status === 'failed' || run.status === 'stuck') {
                tally.failedTickets.add(ticket.key);
            }
            if (run.kind === 'agent' && run.inboxItemId !== null) tally.asked += 1;
            if (run.attempt > 1) tally.reRuns += 1;
            tally.maxTry = Math.max(tally.maxTry, run.attempt);
            if (run.costUsd !== null) {
                tally.cost += run.costUsd;
                tally.costRuns += 1;
            }
            if (run.finishedAt !== null) {
                const ms = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
                if (Number.isFinite(ms) && ms >= 0) {
                    tally.duration += ms;
                    tally.durationRuns += 1;
                }
            }
            for (const event of run.events) {
                if (event.type !== 'checkFailed') continue;
                const message = event.message.trim().slice(0, 200);
                tally.checks.set(message, (tally.checks.get(message) ?? 0) + 1);
            }
            blocks.set(run.title, tally);
        }
    }
    const rows = [...blocks.values()].map((tally) => ({
        block: tally.block,
        kind: tally.kind,
        pipelines: [...tally.pipelines],
        runs: tally.runs,
        passed: tally.passed,
        failed: tally.failed,
        stuck: tally.stuck,
        stopped: tally.stopped,
        askedPerson: tally.asked,
        failureRate: tally.runs === 0 ? 0 : round((tally.failed + tally.stuck) / tally.runs, 3),
        failedChecks: [...tally.checks.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([message, count]) => ({ message, count })),
        avgCostUsd: tally.costRuns === 0 ? null : round(tally.cost / tally.costRuns),
        avgDurationSec:
            tally.durationRuns === 0
                ? null
                : Math.round(tally.duration / tally.durationRuns / 1000),
        loopReRuns: tally.reRuns,
        maxTry: tally.maxTry,
        failedOrStuckTickets: [...tally.failedTickets].slice(0, 5),
    }));
    rows.sort((a, b) => b.runs - a.runs);
    const top = rows
        .filter(({ failed, stuck, failedChecks }) => failed + stuck + failedChecks.length > 0)
        .sort(
            (a, b) =>
                b.failed + b.stuck - (a.failed + a.stuck) ||
                b.failureRate - a.failureRate ||
                b.failedChecks.length - a.failedChecks.length,
        )
        .slice(0, 5)
        .map(({ block, runs, failed, stuck, failureRate, failedChecks, failedOrStuckTickets }) => ({
            block,
            runs,
            failed,
            stuck,
            failureRate,
            topCheck: failedChecks[0]?.message ?? null,
            tickets: failedOrStuckTickets,
        }));
    return {
        tickets: tickets.length,
        ticketsByStatus: byStatus,
        stuckOrStoppedBecause: [...reasons.entries()].map(([code, { count, blocks: at }]) => ({
            code,
            count,
            blocks: [...at].slice(0, 5),
        })),
        topFailingBlocks: top,
        blocks: rows.slice(0, 60),
    };
}
