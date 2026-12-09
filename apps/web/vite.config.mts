import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(() => ({
    root: import.meta.dirname,
    cacheDir: '../../node_modules/.vite/apps/web',
    // The browser calls the API on the web app's own origin, under /api.
    server: {
        port: 4200,
        host: 'localhost',
        proxy: { '/api': 'http://localhost:3000' },
    },
    plugins: [react()],
    build: {
        outDir: '../../dist/apps/web',
        emptyOutDir: true,
        reportCompressedSize: true,
    },
}));
