import { Module } from '@nestjs/common';
import { CommonModule } from './common/common.module';
import { ConfigModule } from './common/config/config.module';
import { HealthController } from './health/health.controller';
import { IdentityModule } from './modules/identity/identity.module';
import { LibraryModule } from './modules/library/library.module';
import { PipelineModule } from './modules/pipeline/pipeline.module';
import { ProjectModule } from './modules/project/project.module';
import { RunModule } from './modules/run/run.module';
import { AssistantModule } from './modules/assistant/assistant.module';
import { PagesModule } from './modules/pages/pages.module';
import { TerminalModule } from './modules/terminal/terminal.module';
import { WorkerModule } from './modules/worker/worker.module';
import { WorkspaceModule } from './modules/workspace/workspace.module';

// Imports common/ and one module per bounded context as they are added (nestjs-conventions).
@Module({
    imports: [
        ConfigModule,
        CommonModule,
        IdentityModule,
        WorkspaceModule,
        WorkerModule,
        LibraryModule,
        ProjectModule,
        PipelineModule,
        RunModule,
        TerminalModule,
        PagesModule,
        AssistantModule,
    ],
    controllers: [HealthController],
})
export class AppModule {}
