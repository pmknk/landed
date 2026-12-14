import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express, {
    type NextFunction,
    type Request,
    type RequestHandler,
    type Response,
} from 'express';

/** Where the API's own routes start; the web app never answers below it. */
const API_PREFIX = '/api';

/** Hashed build files never change, so a browser keeps them; `index.html` is always asked again. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * Serves the built web app from `dir` on the API's own origin, for Landed Desktop
 * (`LANDED_WEB_DIR`): its files, and `index.html` for every other `GET`/`HEAD` that is not under
 * `/api`, so the app's routes load on reload. Anything under `/api` goes on to the API. Throws
 * when `dir` has no `index.html`.
 */
export function staticWeb(dir: string): RequestHandler {
    const root = resolve(dir);
    const index = join(root, 'index.html');
    if (!existsSync(index)) throw new Error(`LANDED_WEB_DIR has no index.html: ${root}`);
    const files = express.static(root, {
        index: false,
        fallthrough: true,
        setHeaders: (res, path) => {
            if (path.includes(`${join(root, 'assets')}`)) res.setHeader('Cache-Control', IMMUTABLE);
        },
    });
    const isApi = (path: string) =>
        path === API_PREFIX || path.toLowerCase().startsWith(`${API_PREFIX}/`);
    return (req: Request, res: Response, next: NextFunction): void => {
        if (isApi(req.path) || (req.method !== 'GET' && req.method !== 'HEAD')) {
            next();
            return;
        }
        files(req, res, () => {
            res.setHeader('Cache-Control', 'no-cache');
            res.sendFile(index);
        });
    };
}
