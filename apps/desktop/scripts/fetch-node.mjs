// Downloads the official Node build Landed Desktop bundles (the version in .nvmrc) for a
// platform and architecture, checks it against nodejs.org's SHASUMS256.txt, and unpacks it to
// dist/apps/desktop/runtime/node: the API, the migrations and the workers run on it, never on
// Electron's own Node.
//
//   node apps/desktop/scripts/fetch-node.mjs [--platform darwin|linux|win32] [--arch x64|arm64]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const { values } = parseArgs({
    options: { platform: { type: 'string' }, arch: { type: 'string' } },
});
const platform = values.platform ?? process.platform;
const arch = values.arch ?? process.arch;
const version = readFileSync(join(root, '.nvmrc'), 'utf8').trim().replace(/^v/, '');

const NAMES = {
    linux: { os: 'linux', ext: 'tar.xz' },
    darwin: { os: 'darwin', ext: 'tar.gz' },
    win32: { os: 'win', ext: 'zip' },
};
const target = NAMES[platform];
if (!target || !['x64', 'arm64'].includes(arch)) {
    console.error(`No Node build for ${platform} ${arch}.`);
    process.exit(1);
}
const base = `node-v${version}-${target.os}-${arch}`;
const archive = `${base}.${target.ext}`;
const url = `https://nodejs.org/dist/v${version}`;
const cache = join(root, 'dist/apps/desktop/.cache');
const out = join(root, 'dist/apps/desktop/runtime/node');
mkdirSync(cache, { recursive: true });

const stamp = join(out, '.landed-node');
if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === `${base}`) {
    console.log(`Node ${version} for ${platform} ${arch} is already in ${out}.`);
    process.exit(0);
}

async function download(name) {
    const response = await fetch(`${url}/${name}`);
    if (!response.ok) throw new Error(`${url}/${name}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
}

const sums = (await download('SHASUMS256.txt')).toString('utf8');
const expected = sums
    .split('\n')
    .map((line) => line.trim().split(/\s+/))
    .find(([, name]) => name === archive)?.[0];
if (!expected) throw new Error(`${archive} is not in SHASUMS256.txt`);

const file = join(cache, archive);
let bytes = existsSync(file) ? readFileSync(file) : null;
const digest = (data) => createHash('sha256').update(data).digest('hex');
if (bytes === null || digest(bytes) !== expected) {
    console.log(`Downloading ${url}/${archive}…`);
    bytes = await download(archive);
    writeFileSync(file, bytes);
}
const actual = digest(bytes);
if (actual !== expected) {
    rmSync(file, { force: true });
    throw new Error(`Checksum mismatch for ${archive}: expected ${expected}, got ${actual}`);
}
console.log(`Verified ${archive} (sha256 ${expected}).`);

const unpack = join(cache, `${base}-unpacked`);
rmSync(unpack, { recursive: true, force: true });
mkdirSync(unpack, { recursive: true });
// bsdtar (macOS, Windows 10+) reads zip; GNU tar reads .tar.xz and .tar.gz.
execFileSync('tar', ['-xf', file, '-C', unpack], { stdio: 'inherit' });
const top = join(unpack, readdirSync(unpack)[0]);
// What the runtime does not need.
for (const extra of ['include', 'share', 'CHANGELOG.md', 'README.md']) {
    rmSync(join(top, extra), { recursive: true, force: true });
}
rmSync(out, { recursive: true, force: true });
mkdirSync(dirname(out), { recursive: true });
renameSync(top, out);
writeFileSync(stamp, `${base}\n`);
rmSync(unpack, { recursive: true, force: true });
console.log(`Node ${version} for ${platform} ${arch} is in ${out}.`);
