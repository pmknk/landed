import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { JsonBodyOnlyMiddleware } from '../../common/http/json-body-only.middleware';
import { LibraryModule } from '../library/library.module';
import { PipelineModule } from '../pipeline/pipeline.module';
import { RunModule } from '../run/run.module';
import { WorkerModule } from '../worker/worker.module';
import { ConductorScheduler } from './conductor-scheduler';
import { ConductorController } from './http/conductor.controller';
import { WorkerConductorController } from './http/worker-conductor.controller';

/**
 * Conductor (dynamic pipelines): sessions where a Planner (a `chat` job with the Conductor
 * tools) drives a ticket with a plan the run engine runs. Its use cases live in the run context;
 * the run module provides them; this module wires the Planner's tool endpoint, Save as pipeline (pipeline context),
 * Save draft agent to the Library (library context) and the scheduler.
 */
@Module({
    imports: [RunModule, PipelineModule, LibraryModule, WorkerModule],
    controllers: [ConductorController, WorkerConductorController],
    providers: [ConductorScheduler],
})
export class ConductorModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(JsonBodyOnlyMiddleware).forRoutes(ConductorController);
    }
}
