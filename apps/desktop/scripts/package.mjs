// Packages Landed Desktop for this platform with electron-builder (nx run desktop:package):
// installs the app's few run-time packages next to the built app (the embedded Postgres
// binaries for this platform among them), then builds the installers into
// dist/apps/desktop/release. Windows: NSIS installer + zip; macOS: dmg + zip; Linux: AppImage.
// LANDED_DESKTOP_VERSION (CI sets it from the desktop-v* tag) overrides the version.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'electron-builder';
import config from '../electron-builder.config.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const app = join(root, 'dist/apps/desktop/app');
const runtime = join(root, 'dist/apps/desktop/runtime');
if (!existsSync(join(app, 'main/main.js')))
    throw new Error('Build the app first (nx run desktop:build).');
if (!existsSync(join(runtime, 'node'))) {
    throw new Error(
        'The bundled Node is missing: run nx run desktop:fetch-node, then desktop:runtime.',
    );
}

const manifestPath = join(app, 'package.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const version = process.env.LANDED_DESKTOP_VERSION?.trim()
    .replace(/^desktop-v/, '')
    .replace(/^v/, '');
if (version) manifest.version = version;
// The embedded Postgres package recreates its libraries' symlinks after install.
manifest.allowScripts = {
    '@embedded-postgres/darwin-arm64': true,
    '@embedded-postgres/darwin-x64': true,
    '@embedded-postgres/linux-x64': true,
    '@embedded-postgres/linux-arm64': true,
    '@embedded-postgres/windows-x64': true,
};
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 4)}\n`);

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execFileSync(npm, ['install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock'], {
    cwd: app,
    stdio: 'inherit',
    shell: process.platform === 'win32',
});

const targets = await build({ config, publish: 'never' });
console.log(`Built:\n${targets.map((file) => `  ${file}`).join('\n')}`);
