import type { DomainEvent, EventBus } from '@landed/kernel';

export type DomainEventHandler = (event: DomainEvent) => Promise<void> | void;

/** Delivers each published event to every subscribed handler, in order, in this process. */
export class InProcessEventBus implements EventBus {
    private readonly handlers: DomainEventHandler[] = [];

    subscribe(handler: DomainEventHandler): void {
        this.handlers.push(handler);
    }

    async publishAll(events: readonly DomainEvent[]): Promise<void> {
        for (const event of events) {
            for (const handler of this.handlers) await handler(event);
        }
    }
}
