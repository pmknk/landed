// electron-builder's settings for Landed Desktop (scripts/package.mjs passes them).
//
// Unsigned for now. To sign later, without changing this file:
// - macOS: set CSC_LINK (the Developer ID Application .p12, base64) and CSC_KEY_PASSWORD, and
//   for notarization APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID (then set
//   `mac.notarize` below to true).
// - Windows: set WIN_CSC_LINK and WIN_CSC_KEY_PASSWORD (or use Azure Trusted Signing through
//   `win.azureSignOptions`).
// .github/workflows/desktop.yml marks where those secrets go.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const electronVersion = JSON.parse(
    readFileSync(join(root, 'node_modules/electron/package.json'), 'utf8'),
).version;

/** Where the releases are; electron-updater reads latest*.yml from the latest one. */
export const RELEASES = 'https://github.com/pmknk/landed/releases/latest/download';

export default {
    appId: 'dev.landed.desktop',
    productName: 'Landed',
    copyright: 'Landed',
    electronVersion,
    directories: {
        app: join(root, 'dist/apps/desktop/app'),
        output: join(root, 'dist/apps/desktop/release'),
        buildResources: join(here, 'resources'),
    },
    // Not packed into an asar archive: the embedded Postgres binaries must run from disk.
    asar: false,
    npmRebuild: false,
    // The API, the CLI, the web app, the migrations and the bundled Node.
    extraResources: [
        {
            from: join(root, 'dist/apps/desktop/runtime'),
            to: 'runtime',
            filter: ['**/*'],
        },
        // A separate entry: electron-builder leaves a folder's node_modules out otherwise.
        {
            from: join(root, 'dist/apps/desktop/runtime/node_modules'),
            to: 'runtime/node_modules',
            filter: ['**/*'],
        },
    ],
    artifactName: 'Landed-${version}-${os}-${arch}.${ext}',
    publish: [{ provider: 'generic', url: RELEASES }],
    mac: {
        target: ['dmg', 'zip'],
        category: 'public.app-category.developer-tools',
        icon: join(here, 'resources/icon.png'),
        hardenedRuntime: true,
        // SIGNING: unsigned until CSC_LINK is set; notarize once APPLE_* are set.
        identity: process.env.CSC_LINK ? undefined : null,
        notarize: false,
    },
    dmg: { title: 'Landed ${version}' },
    win: {
        target: ['nsis', 'zip'],
        icon: join(here, 'resources/icon.png'),
    },
    nsis: {
        // Ends Landed's own processes before files are replaced (build/installer.nsh).
        include: join(here, 'build/installer.nsh'),
        oneClick: false,
        perMachine: false,
        allowToChangeInstallationDirectory: true,
        shortcutName: 'Landed',
    },
    linux: {
        target: ['AppImage'],
        category: 'Development',
        icon: join(here, 'resources/icon.png'),
        executableName: 'landed-desktop',
        synopsis: 'The whole Landed stack and local workers on this computer',
    },
};
