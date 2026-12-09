import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The browser calls the API on the web app's own origin, under /api (ADR 0002). The dev and
// preview servers pass /api on to the API; `changeOrigin` stays off, so the API's Origin check
// sees the browser's own Origin header.
const apiProxy = { '/api': { target: 'http://localhost:3000' } };

export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/apps/web',
    server: { port: 4200, host: 'localhost', proxy: apiProxy },
    preview: { port: 4200, host: 'localhost', proxy: apiProxy },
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
