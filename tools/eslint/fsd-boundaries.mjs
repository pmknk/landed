// Feature-Sliced Design boundaries inside one web package (react-conventions §1, rules 1–3).
//
//   import { fsdBoundaries } from '../../../tools/eslint/fsd-boundaries.mjs';
//   export default [...nx.configs['flat/react'], ...baseConfig, ...fsdBoundaries(import.meta.dirname)];
//
// The zones are generated from the folders under `<packageDir>/src/<layer>/` on every lint
// run, so a new slice is covered without editing a config. The `import` plugin
// (eslint-plugin-import) is registered by `nx.configs['flat/react']`, which every web
// package spreads first; ESLint fails loudly if it is missing.
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

/** Top to bottom: a layer imports only from the layers after it. */
const LAYERS = ['app', 'pages', 'widgets', 'features', 'entities', 'shared'];

/** The layers split into slices; `app` and `shared` hold segments directly. */
const SLICED = new Set(['pages', 'widgets', 'features', 'entities']);

const CONVENTION = '(react-conventions §1)';

const isDirectory = (dir) => existsSync(dir) && statSync(dir).isDirectory();

const slicesOf = (layerDir) =>
    readdirSync(layerDir)
        .filter((name) => isDirectory(path.join(layerDir, name)))
        .sort();

/**
 * The flat-config entries that enforce, for the package at `packageDir`:
 * 1. a layer imports only from layers below it;
 * 2. a slice never imports another slice of its layer;
 * 3. other slices (and the package's `src/index.ts`) reach a slice only through its `index.ts`.
 */
export function fsdBoundaries(packageDir) {
    const src = path.join(packageDir, 'src');
    const layers = LAYERS.filter((layer) => isDirectory(path.join(src, layer)));
    const dirOf = (layer, slice) => path.join(src, layer, ...(slice ? [slice] : []));
    const zones = [];

    layers.forEach((layer, index) => {
        const above = layers.slice(0, index);

        // 1. No import from a higher layer.
        for (const higher of above) {
            zones.push({
                target: dirOf(layer),
                from: dirOf(higher),
                message: `${layer} may not import ${higher}: layers only import downward ${CONVENTION}.`,
            });
        }

        if (!SLICED.has(layer)) return;
        const slices = slicesOf(dirOf(layer));

        for (const slice of slices) {
            // 2. No import from a sibling slice.
            const siblings = slices.filter((other) => other !== slice);
            if (siblings.length > 0) {
                zones.push({
                    target: dirOf(layer, slice),
                    from: siblings.map((sibling) => dirOf(layer, sibling)),
                    message: `${layer}/${slice} may not import another ${layer} slice; move the shared piece down a layer ${CONVENTION}.`,
                });
            }

            // 3. From above, only through the slice's public index.ts.
            zones.push({
                target: [...above.map((higher) => dirOf(higher)), path.join(src, 'index.ts')],
                from: dirOf(layer, slice),
                except: ['./index.ts'],
                message: `import ${layer}/${slice} through its index.ts, not a deep path ${CONVENTION}.`,
            });
        }
    });

    return [
        {
            files: ['src/**/*.{ts,tsx}'],
            settings: {
                'import/resolver': {
                    node: { extensions: ['.ts', '.tsx', '.mts', '.js', '.mjs', '.json'] },
                },
            },
            rules: zones.length > 0 ? { 'import/no-restricted-paths': ['error', { zones }] } : {},
        },
    ];
}
