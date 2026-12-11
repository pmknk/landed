import { Controller, Get, Header, Param, Query, Res } from '@nestjs/common';
import { UsageLiveQuery, UsageQuery, type UsageLive, type UsageSummary } from '@landed/contracts';
import { UsageQueries } from '@landed/run';
import type { Response } from 'express';
import { SignedIn, type SignedInSession } from '../../../common/auth/signed-in.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';

/**
 * The workspace's usage, for any of its members: what Claude Code spent on its workers over a
 * period (totals, series, the heatmap, the tables), what runs now, and the period's records as
 * CSV. "Ask AI" shows only what each person's messages cost. To anyone else it answers 404
 * `WorkspaceNotFound`.
 */
@Controller('workspaces/:workspaceId/usage')
export class UsageController {
    constructor(private readonly usage: UsageQueries) {}

    @Get()
    summary(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Query(new ZodValidationPipe(UsageQuery)) query: UsageQuery,
    ): Promise<UsageSummary> {
        return this.usage.summary({ userId, workspaceId, query });
    }

    /** The last hour, minute by minute, and the runs going on now. */
    @Get('live')
    live(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Query(new ZodValidationPipe(UsageLiveQuery)) query: UsageLiveQuery,
    ): Promise<UsageLive> {
        return this.usage.live({ userId, workspaceId, query });
    }

    /** One line per record of the period under the filters, as a download. */
    @Get('export.csv')
    @Header('Content-Type', 'text/csv; charset=utf-8')
    @Header('Cache-Control', 'no-store')
    async exportCsv(
        @SignedIn() { userId }: SignedInSession,
        @Param('workspaceId') workspaceId: string,
        @Query(new ZodValidationPipe(UsageQuery)) query: UsageQuery,
        @Res({ passthrough: true }) response: Response,
    ): Promise<string> {
        const csv = await this.usage.exportCsv({ userId, workspaceId, query });
        response.setHeader(
            'Content-Disposition',
            `attachment; filename="landed-usage-${query.range}.csv"`,
        );
        return csv;
    }
}
