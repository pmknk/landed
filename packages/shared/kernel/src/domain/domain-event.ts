/** A past-tense fact an aggregate recorded; the use case publishes it after saving. */
export interface DomainEvent {
    /** When it happened, read from the injected `Clock`. */
    readonly occurredAt: Date;
}
