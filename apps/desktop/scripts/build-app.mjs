// Builds Landed Desktop's app folder, dist/apps/desktop/app: the main process (ESM), the two
// preloads (each one CommonJS file, as sandboxed preloads must be), the app's own pages, the
// icons, and its package.json with the few packages the main process loads at run time.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '..');
const root = resolve(project, '../..');
const out = join(root, 'dist/apps/desktop/app');

/** Loaded from node_modules at run time, not bundled. */
const RUNTIME_PACKAGES = ['embedded-postgres', 'electron-updater', 'pg'];
const external = [
    'electron',
    ...RUNTIME_PACKAGES,
    ...builtinModules,
    ...builtinModules.map((name) => `node:${name}`),
];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const common = {
    configFile: false,
    root: project,
    logLevel: 'warn',
    resolve: { tsconfigPaths: true },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
};

// The main process.
await build({
    ...common,
    ssr: { noExternal: true },
    build: {
        ssr: join(project, 'src/main/main.ts'),
        outDir: join(out, 'main'),
        emptyOutDir: true,
        target: 'node22',
        minify: false,
        sourcemap: false,
        rollupOptions: {
            external,
            output: { format: 'es', entryFileNames: 'main.js' },
        },
    },
});

// Each preload as one CommonJS file.
for (const name of ['app-preload', 'shell-preload']) {
    await build({
        ...common,
        ssr: { noExternal: true },
        build: {
            ssr: join(project, `src/preload/${name}.ts`),
            outDir: join(out, 'preload'),
            emptyOutDir: false,
            target: 'chrome130',
            minify: false,
            sourcemap: false,
            rollupOptions: {
                external: ['electron'],
                output: { format: 'cjs', entryFileNames: `${name}.cjs` },
            },
        },
    });
}

// The startup, welcome and setup checks pages.
await build({
    ...common,
    root: join(project, 'src/renderer'),
    base: './',
    build: {
        outDir: join(out, 'renderer'),
        emptyOutDir: true,
        target: 'chrome130',
        modulePreload: { polyfill: false },
        assetsInlineLimit: 0,
        rollupOptions: {
            input: {
                startup: join(project, 'src/renderer/startup.html'),
                checks: join(project, 'src/renderer/checks.html'),
            },
        },
    },
});

cpSync(join(project, 'resources'), join(out, 'resources'), { recursive: true });

// The app's package.json: the project's, with the run-time packages at the versions installed.
const manifest = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'));
const rootManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const versionOf = (name) =>
    rootManifest.dependencies?.[name] ??
    JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
manifest.dependencies = Object.fromEntries(RUNTIME_PACKAGES.map((name) => [name, versionOf(name)]));
writeFileSync(join(out, 'package.json'), `${JSON.stringify(manifest, null, 4)}\n`);
console.log(`Built the desktop app in ${out}`);
