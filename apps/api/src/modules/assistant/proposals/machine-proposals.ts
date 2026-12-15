import {
    GLOBAL_WRITE_DATA,
    GlobalWriteResult,
    isTestRunOver,
    parseSkillMarkdown,
    TestRunKind,
    TestRunState,
    type ChatSuggestion,
} from '@landed/contracts';
import { placedItems } from '@landed/run';
import type { ProposalDeps } from './proposal-deps';
import {
    adminOnly,
    meta,
    preview,
    ProposalRefused,
    type Applied,
    type Inspection,
    type ProposalContext,
    type ProposalHandler,
    type ProposalOf,
} from './proposal-kit';

// An existing skill's SKILL.md or agent file on a worker's machine (`~/.claude`), changed by a
// proposal: applied with a `writeGlobal` job on that worker that replaces only that file (a
// skill's other files stay), atomically, and reads the machine again so Landed's index shows
// the new text at once. Apply waits for the job: the card says "applied" only after the worker
// wrote the file, and shows the worker's error otherwise.

export const MACHINE_KINDS = ['updateMachineItem'] as const;

/** How long Apply waits for the worker to write the file. */
const WRITE_WAIT_MS = 60_000;
const POLL_MS = 1_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Proposal = ProposalOf<'updateMachineItem'>;

interface Target {
    /** The item's name as it is on the machine (its case). */
    readonly name: string;
    readonly workerName: string;
    /** `~/.claude/skills/x/SKILL.md`, `~/.claude/agents/x.md`. */
    readonly path: string;
    /** The file's text as last scanned (agents); null when the index does not keep it. */
    readonly scanned: string | null;
}

export class MachineProposals implements ProposalHandler {
    constructor(private readonly deps: ProposalDeps) {}

    /** The item on the worker's machine, as Landed last read it; refuses what is not there. */
    private async target(ctx: ProposalContext, proposal: Proposal): Promise<Target> {
        const [repositories, workers] = await Promise.all([
            this.deps.listRepositories.execute({ workspaceId: ctx.workspaceId }),
            this.deps.workers.list(ctx.workspaceId),
        ]);
        const worker = workers.find(({ id }) => id === proposal.workerId);
        if (worker === undefined) throw new ProposalRefused('There is no such worker.');
        if (!worker.showGlobalSkills) {
            throw new ProposalRefused(
                `${worker.name} does not show its machine's skills and agents in Landed (Workers page), so Landed does not write there.`,
            );
        }
        const placed = await placedItems(this.deps.library, ctx, repositories, workers);
        const wanted = proposal.name.toLowerCase();
        if (proposal.itemKind === 'skill') {
            const found = placed.skills.find(
                (one) => one.workerId === worker.id && one.folder.toLowerCase() === wanted,
            );
            if (found === undefined) {
                throw new ProposalRefused(
                    `There is no skill "${proposal.name}" on ${worker.name}'s machine (as Landed last read it). This proposal only changes a skill that is there; list_skills shows each machine's skills.`,
                );
            }
            return {
                name: found.folder,
                workerName: worker.name,
                path: `~/.claude/skills/${found.folder}/SKILL.md`,
                scanned: null,
            };
        }
        const found = placed.agents.find(
            (one) => one.workerId === worker.id && one.name.toLowerCase() === wanted,
        );
        if (found === undefined) {
            throw new ProposalRefused(
                `There is no agent file "${proposal.name}" on ${worker.name}'s machine (as Landed last read it). This proposal only changes an agent file that is there; list_agents shows each machine's agents.`,
            );
        }
        return {
            name: found.name,
            workerName: worker.name,
            path: `~/.claude/agents/${found.name}.md`,
            scanned: found.text,
        };
    }

    async inspect(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Inspection> {
        if (proposal.kind !== 'updateMachineItem') {
            throw new ProposalRefused(`${proposal.kind} is not a machine change.`);
        }
        const target = await this.target(ctx, proposal);
        const before = ctx.liveText ?? target.scanned;
        const notes: string[] = [];
        if (before === null) {
            notes.push(
                `The current text could not be read for the diff (the file is on ${target.workerName}, not on the worker this chat runs on); applying replaces the whole file.`,
            );
        }
        if (proposal.itemKind === 'skill') {
            notes.push("Only SKILL.md changes; the skill's other files stay as they are.");
            const parsed = parseSkillMarkdown(proposal.text);
            if (parsed.description === undefined) {
                notes.push(
                    'The new SKILL.md has no `description:` in its frontmatter: Claude Code picks skills by it.',
                );
            }
        }
        return {
            title: `${target.name} on ${target.workerName}`,
            meta: meta({
                blocked: adminOnly(ctx),
                confirm: `Writes ${target.path} on ${target.workerName}: the file there is replaced.`,
                undoable: false,
                undoNote:
                    'Written on the machine: Undo cannot take it back (the old text is in the diff).',
                preview: preview({
                    code: { language: 'markdown', text: proposal.text, before },
                    notes,
                }),
            }),
        };
    }

    async apply(ctx: ProposalContext, proposal: ChatSuggestion): Promise<Applied> {
        if (proposal.kind !== 'updateMachineItem') {
            throw new ProposalRefused(`${proposal.kind} is not a machine change.`);
        }
        const target = await this.target(ctx, proposal);
        const who = { userId: ctx.userId, workspaceId: ctx.workspaceId };
        const isSkill = proposal.itemKind === 'skill';
        const queued = await this.deps.createTestRun
            .execute({
                ...who,
                request: {
                    kind: TestRunKind.enum.writeGlobal,
                    workerId: proposal.workerId,
                    projectId: null,
                    write: {
                        item: isSkill
                            ? { kind: 'skill', name: target.name }
                            : { kind: 'agent', name: target.name },
                        files: [
                            {
                                path: isSkill ? 'SKILL.md' : `${target.name}.md`,
                                content: proposal.text,
                                executable: false,
                                blob: null,
                            },
                        ],
                        keepOtherFiles: true,
                    },
                },
            })
            .catch((error: unknown) => {
                const name = error instanceof Error ? error.name : '';
                throw new ProposalRefused(
                    name === 'WorkerOffline'
                        ? `${target.workerName} is offline: nothing was written.`
                        : `Could not ask ${target.workerName} to write it: ${error instanceof Error ? error.message : String(error)}`,
                );
            });
        const until = Date.now() + WRITE_WAIT_MS;
        let run = queued;
        while (!isTestRunOver(run.state) && Date.now() < until) {
            await sleep(POLL_MS);
            run = await this.deps.getTestRun.execute({ ...who, testRunId: queued.id });
        }
        if (!isTestRunOver(run.state)) {
            throw new ProposalRefused(
                `${target.workerName} has not written ${target.path} within a minute (the job is still ${run.state}); open the item's page to see whether it changed before you try again.`,
            );
        }
        if (run.state !== TestRunState.enum.finished) {
            throw new ProposalRefused(
                `${target.workerName} did not write ${target.path}: ${run.error ?? run.state}.`,
            );
        }
        const written = GlobalWriteResult.safeParse(run.data?.[GLOBAL_WRITE_DATA]);
        const file = written.success ? written.data.files[0] : undefined;
        if (file === undefined) {
            throw new ProposalRefused(
                `${target.workerName} finished without saying it wrote ${target.path}; check the item's page.`,
            );
        }
        return {
            result: {
                place: 'machine',
                itemId: null,
                name: target.name,
                repositoryId: null,
                workerId: proposal.workerId,
                path: isSkill
                    ? `/skills/global/${proposal.workerId}/${target.name}`
                    : `/agents/global/${proposal.workerId}/${target.name}`,
                prUrl: null,
                openedInEditor: false,
            },
            undo: null,
        };
    }

    undo(): Promise<void> {
        return Promise.reject(new ProposalRefused('A file written on a machine cannot be undone.'));
    }
}
