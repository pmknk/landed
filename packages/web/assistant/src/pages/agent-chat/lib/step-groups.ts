import type { ChatStep, ChatStepKind } from '@landed/contracts';

/** Consecutive steps of one kind, shown as one row: "Read apps/api/src/… · 3 files". */
export interface StepGroup {
    readonly kind: ChatStepKind;
    readonly tool: string;
    readonly labels: readonly string[];
}

/** The steps of an answer as rows, saved memories and warnings left out (their own rows). */
export function stepGroupsOf(steps: readonly ChatStep[]): StepGroup[] {
    const groups: { kind: ChatStepKind; tool: string; labels: string[] }[] = [];
    for (const step of steps) {
        if (step.kind === 'memorySave' || step.kind === 'warning') continue;
        const last = groups.at(-1);
        if (last !== undefined && last.kind === step.kind) last.labels.push(step.label);
        else groups.push({ kind: step.kind, tool: step.tool, labels: [step.label] });
    }
    return groups;
}

/** The folder the labels share, for "Read apps/api/src/queue/…"; '' when they share none. */
export function commonFolder(labels: readonly string[]): string {
    if (labels.length < 2) return '';
    const parts = labels.map((label) => label.split('/'));
    const shortest = Math.min(...parts.map((one) => one.length - 1));
    const shared: string[] = [];
    for (let index = 0; index < shortest; index += 1) {
        const segment = parts[0]?.[index];
        if (segment === undefined || parts.some((one) => one[index] !== segment)) break;
        shared.push(segment);
    }
    return shared.length === 0 ? '' : `${shared.join('/')}/`;
}

/** The hosts of web steps' labels (URLs or hosts), for the row's end: "docs.bullmq.io, …". */
export function hostsOf(labels: readonly string[]): string[] {
    const hosts = labels.flatMap((label) => {
        try {
            return [new URL(label).host];
        } catch {
            return /^[\w-]+(\.[\w-]+)+$/.test(label) ? [label] : [];
        }
    });
    return [...new Set(hosts)];
}

/** How long an answer took, in whole seconds; null while it runs. */
export function secondsOf(createdAt: string, finishedAt: string | null): number | null {
    if (finishedAt === null) return null;
    return Math.max(0, Math.round((Date.parse(finishedAt) - Date.parse(createdAt)) / 1000));
}
