import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';

/**
 * Wakes the readers of a ticket's run log when a worker appended to it, in this API process.
 * The stream also reads the log every few seconds, so a reader of another API instance (or one
 * that missed a signal) is late by at most that.
 */
@Injectable()
export class RunLogSignals {
    private readonly emitter = new EventEmitter();

    constructor() {
        // One listener per open stream.
        this.emitter.setMaxListeners(0);
    }

    notify(ticketId: string): void {
        this.emitter.emit(ticketId);
    }

    /** Calls `listener` each time the ticket's log grows; the answer stops it. */
    subscribe(ticketId: string, listener: () => void): () => void {
        this.emitter.on(ticketId, listener);
        return () => this.emitter.off(ticketId, listener);
    }
}
