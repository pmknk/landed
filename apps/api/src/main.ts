import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { staticWeb } from './common/http/static-web';

/** How long the API may take to close when Landed Desktop stops it, before it just exits. */
const CLOSE_TIMEOUT_MS = 2_000;

async function bootstrap(): Promise<void> {
    // The raw body is kept for the Wait block's webhook, whose signature is over its bytes.
    // `forceCloseConnections`: closing the app ends open connections (event streams, workers'
    // held claims) instead of waiting for them, so a stop never hangs on them.
    const nest = await NestFactory.create<NestExpressApplication>(AppModule, {
        rawBody: true,
        forceCloseConnections: true,
    });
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
    // The app also asks it to stop over the channel (`landed-api-stop`, its way on Windows,
    // which has no SIGTERM): it closes, or exits anyway after CLOSE_TIMEOUT_MS.
    if (typeof process.send === 'function') {
        let closing = false;
        const stop = (why: string) => {
            if (closing) return;
            closing = true;
            const started = Date.now();
            setTimeout(() => {
                Logger.warn(`Did not close within ${CLOSE_TIMEOUT_MS} ms (${why}); exiting.`);
                process.exit(0);
            }, CLOSE_TIMEOUT_MS).unref();
            void app
                .close()
                .catch((error: unknown) => Logger.error(`Close failed: ${String(error)}`))
                .finally(() => {
                    Logger.log(`Closed in ${Date.now() - started} ms (${why}).`);
                    process.exit(0);
                });
        };
        process.on('message', (message: unknown) => {
            if (
                typeof message === 'object' &&
                message !== null &&
                (message as { type?: unknown }).type === 'landed-api-stop'
            )
                stop('asked by Landed Desktop');
        });
        process.once('disconnect', () => stop('Landed Desktop went away'));
    }
    Logger.log(`API listening on http://${host ?? 'localhost'}:${port}/api`);
}

void bootstrap();
