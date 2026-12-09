import type { DomainEvent } from '../domain/domain-event';

/** Delivers the events a use case recorded, after it saved them. */
export interface EventBus {
    publishAll(events: readonly DomainEvent[]): Promise<void>;
}
