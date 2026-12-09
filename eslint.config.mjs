import nx from '@nx/eslint-plugin';
import prettier from 'eslint-config-prettier';

export default [
    ...nx.configs['flat/base'],
    ...nx.configs['flat/typescript'],
    ...nx.configs['flat/javascript'],
    {
        ignores: [
            '**/dist',
            '**/coverage',
            '**/.nx',
            '**/node_modules',
            '**/vite.config.*.timestamp*',
        ],
    },
    {
        files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx', '**/*.mjs', '**/*.cjs'],
        rules: {
            '@nx/enforce-module-boundaries': [
                'error',
                {
                    enforceBuildableLibDependency: true,
                    allow: [],
                    depConstraints: [{ sourceTag: '*', onlyDependOnLibsWithTags: ['*'] }],
                },
            ],
        },
    },
    {
        // Project config files extend the root config by path; they are not project code.
        files: ['**/eslint.config.mjs', '**/vite.config.mts', '**/webpack.config.js'],
        rules: { '@nx/enforce-module-boundaries': 'off' },
    },
    prettier,
];
