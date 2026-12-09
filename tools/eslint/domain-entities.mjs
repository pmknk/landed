// Web domain packages share only their entities (ADR 0016, react-conventions §1 rule 4).
//
//   import { domainImportRestrictions } from '../../../tools/eslint/domain-entities.mjs';
//   const domains = domainImportRestrictions(import.meta.dirname);
//   'no-restricted-imports': ['error', { paths: domains.paths, patterns: [...domains.patterns, …] }]
//
// Nx tags let one `type:web-feature` package depend on another; this rule narrows that to
// the names the other package exports from its `entities/` layer, through its public entry.
// The allowed names are read from each package's `src/index.ts` on every lint run, so a new
// entity export needs no config change, and a page, widget, feature or `shared/` export of
// another domain package fails lint. Deep paths (`@landed/web-auth/testing`, `…/src/…`) fail
// too. `no-restricted-imports` rules do not merge across config entries, so the caller puts
// these `paths` and `patterns` into its one rule, next to its own patterns.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const WEB_FEATURE_TAG = 'type:web-feature';
const CONVENTION = '(ADR 0016, react-conventions §1)';

/** `export { a, b as c, type D } from './entities/<slice>'` → the exported names. */
const ENTITY_EXPORT = /export\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]\.\/entities\/[^'"]+['"]/g;
const STAR_ENTITY_EXPORT = /export\s*\*\s*(?:as\s+\w+\s*)?from\s*['"]\.\/entities\//;

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The exported name of one specifier: `type X` → `X`, `a as b` → `b`. */
const exportedName = (specifier) =>
    specifier
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)
        .pop()
        .trim();

/** The names a package's `src/index.ts` re-exports from its `entities/` layer. */
export function entityExports(indexSource) {
    if (STAR_ENTITY_EXPORT.test(indexSource)) {
        throw new Error(
            `Re-export entities by name, not with "export *": the entities-only rule lists the names ${CONVENTION}.`,
        );
    }
    return [...indexSource.matchAll(ENTITY_EXPORT)]
        .flatMap((match) => match[1].split(','))
        .map(exportedName)
        .filter(Boolean)
        .sort();
}

/** Every web domain package (tag `type:web-feature`) beside `packageDir`, with its import path. */
function otherDomainPackages(packageDir) {
    const webDir = path.dirname(packageDir);
    const workspaceRoot = path.resolve(webDir, '../..');
    const aliases = readJson(path.join(workspaceRoot, 'tsconfig.base.json')).compilerOptions.paths;
    return readdirSync(webDir)
        .map((name) => path.join(webDir, name))
        .filter((dir) => path.resolve(dir) !== path.resolve(packageDir))
        .filter((dir) => existsSync(path.join(dir, 'project.json')))
        .filter((dir) =>
            (readJson(path.join(dir, 'project.json')).tags ?? []).includes(WEB_FEATURE_TAG),
        )
        .map((dir) => {
            const entry = `./${path.relative(workspaceRoot, path.join(dir, 'src', 'index.ts'))}`;
            const importPath = Object.keys(aliases).find((alias) => aliases[alias].includes(entry));
            if (!importPath)
                throw new Error(`No import path in tsconfig.base.json maps to ${entry}.`);
            return { importPath, index: path.join(dir, 'src', 'index.ts') };
        });
}

/**
 * The `paths` and `patterns` of a `no-restricted-imports` rule that let the package at
 * `packageDir` import another web domain package only by the names it exports from its
 * `entities/` layer, and never through a deep path.
 */
export function domainImportRestrictions(packageDir) {
    const others = otherDomainPackages(packageDir);
    const paths = others.map(({ importPath, index }) => {
        const entities = entityExports(readFileSync(index, 'utf8'));
        const message = `another domain package is imported only for its entities ${CONVENTION}.`;
        return entities.length > 0
            ? { name: importPath, allowImportNames: entities, message }
            : { name: importPath, message };
    });
    const patterns = others.map(({ importPath }) => ({
        group: [`${importPath}/*`],
        message: `import another domain package only through its public entry, for its entities ${CONVENTION}.`,
    }));
    return { paths, patterns };
}
