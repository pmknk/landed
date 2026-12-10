import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap(): Promise<void> {
    // The raw body is kept for the Wait block's webhook, whose signature is over its bytes.
    const app = configureApp(await NestFactory.create(AppModule, { rawBody: true }));
    app.enableShutdownHooks();
    // PORT is what a hosting platform sets; LANDED_API_PORT is the local port from .env.
    const port = Number(process.env['PORT'] || process.env['LANDED_API_PORT'] || 3000);
    await app.listen(port);
    Logger.log(`API listening on http://localhost:${port}/api`);
}

void bootstrap();
