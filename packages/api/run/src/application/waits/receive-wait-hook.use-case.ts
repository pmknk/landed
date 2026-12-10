import { evaluateJsonPath, PipelineNodeKind, type WaitHookAnswer } from '@landed/contracts';
import type { RunTransaction } from '../../domain/ports/run-transaction';
import type { TicketRepository } from '../../domain/ports/ticket.repository';
import type { WaitHooks } from '../../domain/ports/wait-hooks';
import { InvalidPayload, InvalidSignature, WaitHookNotFound } from '../../domain/run.errors';
import type { Ticket } from '../../domain/ticket/ticket.aggregate';
import { advance, type EngineDeps } from '../engine/carry-out';

/**
 * Whether the value a webhook's payload names the ticket by is this ticket: its branch
 * (`landed/WEB-12`, also as `refs/heads/landed/WEB-12`) or its key (`WEB-12`).
 */
function namesTicket(value: unknown, ticket: Ticket): boolean {
    if (typeof value !== 'string') return false;
    const named = value.trim().replace(/^refs\/heads\//, '');
    return named === ticket.branch || named === ticket.key;
}

/**
 * `POST /api/hooks/wait/:token`: a call to a Wait block's webhook, from CI or another system.
 * Its signature is checked first (`WaitHookNotFound`, `InvalidSignature`), then its body is read
 * as JSON (`InvalidPayload`). Each ticket that waits on this webhook and that the payload names
 * — the value at the block's JSONPath is its branch or its key — finishes its wait with the
 * output the payload picks. Answers how many tickets it moved on.
 */
export class ReceiveWaitHook {
    constructor(
        private readonly deps: EngineDeps & {
            transaction: RunTransaction;
            tickets: TicketRepository;
            hooks: WaitHooks;
        },
    ) {}

    async execute(input: {
        token: string;
        body: Uint8Array;
        signature: string | undefined;
    }): Promise<WaitHookAnswer> {
        const check = await this.deps.hooks.check(input.token, input.body, input.signature);
        if (check.kind === 'unknown') throw new WaitHookNotFound();
        if (check.kind === 'invalid') throw new InvalidSignature();
        let payload: unknown;
        try {
            payload = JSON.parse(new TextDecoder().decode(input.body));
        } catch {
            throw new InvalidPayload();
        }
        const waiting = await this.deps.tickets.listWaitingOnHook(input.token);
        let matched = 0;
        for (const found of waiting) {
            if (found.workspaceId !== check.workspaceId) continue;
            const moved = await this.deps.transaction.runLocked(
                `ticket:${found.id}`,
                async (scope) => {
                    const ticket = await scope.tickets.get(found.workspaceId, found.id);
                    if (ticket === null || ticket.waitHook !== input.token) return false;
                    const node = ticket.runGraph.nodes.find(
                        ({ id }) => id === ticket.run.currentNodeId,
                    );
                    if (node?.kind !== PipelineNodeKind.enum.wait) return false;
                    let named: unknown;
                    try {
                        named = evaluateJsonPath(payload, node.matchPath);
                    } catch {
                        return false;
                    }
                    if (!namesTicket(named, ticket)) return false;
                    const { ignored } = await advance(
                        scope,
                        ticket,
                        { type: 'hookReceived', payload },
                        this.deps,
                    );
                    return !ignored;
                },
            );
            if (moved) matched += 1;
        }
        return { matched };
    }
}
