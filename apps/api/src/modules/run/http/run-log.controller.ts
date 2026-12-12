import { Controller, Get, Logger, Param, Query, Req, Res } from '@nestjs/common';
import { ReadRunLog, cursorOf } from '@landed/run';
import { RunLogStreamEvent, type RunLogJob, type RunLogPage } from '@landed/contracts';
import type { Request, Response } from 'express';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { RunLogSignals } from '../run-log-signals';

/** How often an open stream reads the log even without a signal, in milliseconds. */
const STREAM_READ_EVERY_MS = 2_000;
/** How often an idle stream sends a comment, so proxies keep it open, in milliseconds. */
const STREAM_PING_EVERY_MS = 15_000;
/** How long one stream stays open; the browser's EventSource then opens it again. */
const STREAM_LIFETIME_MS = 10 * 60_000;

/**
 * A ticket's run log, for anyone who can read the ticket (others: 404 like the ticket): a page
 * of entries after a cursor, the live stream of them (server-sent events, the session cookie as
 * every request; `Last-Event-ID` or `?after=` resume it) and what one job started with.
 */
@Controller('workspaces/:workspaceId/projects/:projectId/tickets/:number/run-log')
export class RunLogController {
    private readonly logger = new Logger(RunLogController.name);

    constructor(
        private readonly readRunLog: ReadRunLog,
        private readonly signals: RunLogSignals,
    ) {}

    /** The entries after `?after=` (0 for the start), oldest first, at most 500. */
    @Get()
    page(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Query('after') after?: string,
        @Query('limit') limit?: string,
    ): Promise<RunLogPage> {
        return this.readRunLog.page({ userId, workspaceId, projectId, number, after, limit });
    }

    /**
     * `text/event-stream`: an `entries` event (a `RunLogPage`, its `cursor` as the event's id)
     * each time the log grows, from the cursor on; a `ping` comment while it is quiet.
     */
    @Get('stream')
    async stream(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Req() req: Request,
        @Res() res: Response,
        @Query('after') after?: string,
    ): Promise<void> {
        const ticketId = await this.readRunLog.ticketIdOf({
            userId,
            workspaceId,
            projectId,
            number,
        });
        const lastEventId = req.header('last-event-id');
        let cursor = cursorOf(lastEventId ?? after);
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        res.write('retry: 2000\n\n');

        let closed = false;
        let reading = false;
        let again = false;
        const read = async (): Promise<void> => {
            if (closed) return;
            if (reading) {
                again = true;
                return;
            }
            reading = true;
            try {
                do {
                    again = false;
                    for (;;) {
                        const page = await this.readRunLog.pageOf(ticketId, cursor);
                        if (closed) return;
                        if (page.cursor === cursor) break;
                        cursor = page.cursor;
                        res.write(
                            `id: ${cursor}\nevent: ${RunLogStreamEvent.Entries}\ndata: ${JSON.stringify(page)}\n\n`,
                        );
                        if (!page.more) break;
                    }
                } while (again && !closed);
            } catch (error) {
                this.logger.warn(
                    `Could not read a run log: ${error instanceof Error ? error.message : String(error)}`,
                );
            } finally {
                reading = false;
            }
        };
        const unsubscribe = this.signals.subscribe(ticketId, () => void read());
        const poll = setInterval(() => void read(), STREAM_READ_EVERY_MS);
        const ping = setInterval(() => {
            if (!closed) res.write(`: ${RunLogStreamEvent.Ping}\n\n`);
        }, STREAM_PING_EVERY_MS);
        const close = () => {
            if (closed) return;
            closed = true;
            unsubscribe();
            clearInterval(poll);
            clearInterval(ping);
            clearTimeout(lifetime);
            res.end();
        };
        const lifetime = setTimeout(close, STREAM_LIFETIME_MS);
        req.on('close', close);
        await read();
    }

    /** What one of the ticket's jobs started with: its inputs, secrets by name and the prompt. */
    @Get('jobs/:jobId')
    job(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Param('projectId') projectId: string,
        @Param('number') number: string,
        @Param('jobId') jobId: string,
    ): Promise<RunLogJob> {
        return this.readRunLog.job({ userId, workspaceId, projectId, number, jobId });
    }
}
