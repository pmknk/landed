import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { staticWeb } from './common/http/static-web';

async function bootstrap(): Promise<void> {
    // The raw body is kept for the Wait block's webhook, whose signature is over its bytes.
    const nest = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
    // Landed Desktop serves the built web app from the API's own origin (LANDED_WEB_DIR);
    // anywhere else the web app is served on its own and this is unset.
    const webDir = process.env['LANDED_WEB_DIR']?.trim();
    if (webDir) nest.use(staticWeb(webDir));
    const app = configureApp(nest);
    // A skill read live reports its whole folder (up to 20 MB, binary files in base64) and a
    // skill with its text files is saved in one body: JSON bodies up to 32 MB (Express's
    // default is 100 KB).
    app.useBodyParser('json', { limit: '32mb' });
    app.enableShutdownHooks();
    // PORT is what a hosting platform sets; LANDED_API_PORT is the local port from .env.
    const port = Number(process.env['PORT'] || process.env['LANDED_API_PORT'] || 3000);
    // LANDED_API_HOST binds one address (Landed Desktop: 127.0.0.1, or 0.0.0.0 when the person
    // allows their network); unset, every address, as before.
    const host = process.env['LANDED_API_HOST']?.trim() || undefined;
    await (host === undefined ? app.listen(port) : app.listen(port, host));
    // Started by Landed Desktop, the API has an IPC channel to the app: when the app goes away
    // (even killed), the API stops too instead of holding its port.
    if (typeof process.send === 'function') {
        process.once('disconnect', () => void app.close().finally(() => process.exit(0)));
    }
    Logger.log(`API listening on http://${host ?? 'localhost'}:${port}/api`);
}

void bootstrap();
