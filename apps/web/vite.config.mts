import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The browser calls the API on the web app's own origin, under /api (ADR 0002). The dev and
// preview servers pass /api on to the API; `changeOrigin` stays off, so the API's Origin check
// sees the browser's own Origin header. `ws` passes the terminal's WebSockets on too. The ports
// follow LANDED_API_PORT and LANDED_WEB_PORT when they are set (as in .env).
const apiPort = process.env['LANDED_API_PORT'] || '3000';
const webPort = Number(process.env['LANDED_WEB_PORT'] || 4200);
const apiProxy = { '/api': { target: `http://localhost:${apiPort}`, ws: true } };

export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/apps/web',
    server: { port: webPort, host: 'localhost', proxy: apiProxy },
    preview: { port: webPort, host: 'localhost', proxy: apiProxy },
    resolve: {
        // The web packages are imported by their `@landed/*` paths in tsconfig.base.json.
        tsconfigPaths: true,
    },
    plugins: [
        tanstackRouter({
            target: 'react',
            routesDirectory: './src/routes',
            generatedRouteTree: './src/routeTree.gen.ts',
        }),
        react(),
        tailwindcss(),
    ],
    build: {
        outDir: '../../dist/apps/web',
        emptyOutDir: true,
        reportCompressedSize: true,
    },
}));
