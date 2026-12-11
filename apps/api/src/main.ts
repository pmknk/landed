import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap(): Promise<void> {
    // The raw body is kept for the Wait block's webhook, whose signature is over its bytes.
    const app = configureApp(
        await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true }),
    );
    // A skill read live reports its whole folder (up to 20 MB, binary files in base64) and a
    // skill with its text files is saved in one body: JSON bodies up to 32 MB (Express's
    // default is 100 KB).
    app.useBodyParser('json', { limit: '32mb' });
    app.enableShutdownHooks();
    // PORT is what a hosting platform sets; LANDED_API_PORT is the local port from .env.
    const port = Number(process.env['PORT'] || process.env['LANDED_API_PORT'] || 3000);
    await app.listen(port);
    Logger.log(`API listening on http://localhost:${port}/api`);
}

void bootstrap();
