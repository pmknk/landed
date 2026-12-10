import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { GreetWorker, RecordHeartbeat, type AuthenticatedWorker } from '@landed/worker';
import { WorkerHeartbeat, WorkerHello, type WorkerHelloAnswer } from '@landed/contracts';
import { Public } from '../../../common/auth/public.decorator';
import { ZodValidationPipe } from '../../../common/http/zod-validation.pipe';
import { CurrentWorker } from './current-worker.decorator';
import { WorkerTokenGuard } from './worker-token.guard';

/**
 * The routes a worker process calls. No session: `@Public()` for the session guard, and the
 * worker's token as a bearer token instead (`WorkerTokenGuard`). They use no cookie, so the
 * Origin check skips them; they still take JSON bodies only.
 */
@Controller('worker-api')
@Public()
@UseGuards(WorkerTokenGuard)
export class WorkerApiController {
    constructor(
        private readonly greetWorker: GreetWorker,
        private readonly recordHeartbeat: RecordHeartbeat,
    ) {}

    /** The worker (re)connects: tells its host, learns who it is and how often to beat. */
    @Post('hello')
    @HttpCode(HttpStatus.OK)
    hello(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Body(new ZodValidationPipe(WorkerHello)) hello: WorkerHello,
    ): Promise<WorkerHelloAnswer> {
        return this.greetWorker.execute({ worker, hello });
    }

    /** The worker is still connected; with the names of its secrets when it read them again. */
    @Post('heartbeat')
    @HttpCode(HttpStatus.NO_CONTENT)
    heartbeat(
        @CurrentWorker() worker: AuthenticatedWorker,
        @Body(new ZodValidationPipe(WorkerHeartbeat)) heartbeat: WorkerHeartbeat,
    ): Promise<void> {
        return this.recordHeartbeat.execute({ worker, heartbeat });
    }
}
