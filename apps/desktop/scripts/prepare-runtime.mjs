// Puts together dist/apps/desktop/runtime, what Landed Desktop runs its stack from:
//   api/      the built API (dist/apps/api)          web/     the built web app (dist/apps/web)
//   cli/      the built `landed` CLI (dist/apps/cli)  tools/   db-migrate.mjs, as in the repo
//   packages/api/<context>/src/infrastructure/db/migrations   every context's migrations
//   node_modules/  the API's, the CLI's and the migrations' production packages
//   node/     the bundled Node (scripts/fetch-node.mjs; kept when it is there)
// The packages are installed with the bundled Node's own npm when it is there, so node-pty is
// built for (or its prebuild matches) exactly that Node.
import { execFileSync } from 'node:child_process';
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const dist = join(root, 'dist/apps');
const out = join(dist, 'desktop/runtime');

for (const app of ['api', 'cli', 'web']) {
    if (!existsSync(join(dist, app)))
        throw new Error(`Build ${app} first (dist/apps/${app} is missing).`);
}

mkdirSync(out, { recursive: true });
for (const entry of readdirSync(out))
    if (entry !== 'node') rmSync(join(out, entry), { recursive: true, force: true });

const copy = (from, to) =>
    cpSync(from, join(out, to), { recursive: true, filter: (path) => !path.endsWith('.map') });
copy(join(dist, 'api'), 'api');
copy(join(dist, 'cli'), 'cli');
copy(join(dist, 'web'), 'web');
copy(join(root, 'tools/db-migrate.mjs'), 'tools/db-migrate.mjs');
const contexts = readdirSync(join(root, 'packages/api'));
for (const context of contexts) {
    const migrations = join(root, 'packages/api', context, 'src/infrastructure/db/migrations');
    if (existsSync(migrations))
        copy(migrations, `packages/api/${context}/src/infrastructure/db/migrations`);
}

// One package.json with every production package the three need, at the repo's versions.
const rootManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const dependencies = {};
for (const app of ['api', 'cli']) {
    const manifest = JSON.parse(readFileSync(join(dist, app, 'package.json'), 'utf8'));
    Object.assign(dependencies, manifest.dependencies);
}
for (const name of ['drizzle-orm', 'pg']) dependencies[name] = rootManifest.dependencies[name];
writeFileSync(
    join(out, 'package.json'),
    `${JSON.stringify(
        {
            name: 'landed-desktop-runtime',
            private: true,
            dependencies,
            // node-pty builds its native module for this Node where it has no prebuild (Linux).
            allowScripts: { 'node-pty': true },
        },
        null,
        4,
    )}\n`,
);

const isWindows = process.platform === 'win32';
const bundledNode = join(out, 'node', isWindows ? 'node.exe' : 'bin/node');
const bundledNpm = join(
    out,
    'node',
    isWindows ? 'node_modules/npm/bin/npm-cli.js' : 'lib/node_modules/npm/bin/npm-cli.js',
);
const [node, npmArgs] =
    existsSync(bundledNode) && existsSync(bundledNpm)
        ? [bundledNode, [bundledNpm]]
        : [
              process.execPath,
              [
                  join(
                      dirname(process.execPath),
                      isWindows
                          ? 'node_modules/npm/bin/npm-cli.js'
                          : '../lib/node_modules/npm/bin/npm-cli.js',
                  ),
              ],
          ];
console.log(`Installing the runtime's packages with ${node}…`);
execFileSync(
    node,
    [...npmArgs, 'install', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock'],
    {
        cwd: out,
        stdio: 'inherit',
        env: {
            ...process.env,
            PATH: `${dirname(node)}${isWindows ? ';' : ':'}${process.env.PATH ?? ''}`,
        },
    },
);
// node-pty ships prebuilds for every platform and its sources: keep only this platform's.
const pty = join(out, 'node_modules/node-pty');
const prebuilds = join(pty, 'prebuilds');
if (existsSync(prebuilds)) {
    for (const dir of readdirSync(prebuilds)) {
        if (dir !== `${process.platform}-${process.arch}`)
            rmSync(join(prebuilds, dir), { recursive: true, force: true });
    }
}
for (const extra of isWindows ? ['src', 'deps'] : ['src', 'deps', 'third_party']) {
    rmSync(join(pty, extra), { recursive: true, force: true });
}
// node-pty's spawn-helper must be executable (npm may drop the bit on its prebuilds).
if (!isWindows && existsSync(prebuilds)) {
    for (const dir of readdirSync(prebuilds)) {
        const helper = join(prebuilds, dir, 'spawn-helper');
        if (existsSync(helper)) execFileSync('chmod', ['+x', helper]);
    }
}
console.log(`The runtime is in ${out}.`);
