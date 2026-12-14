import baseConfig from '../../../eslint.config.mjs';

// Layer rules (nestjs-conventions). A later block replaces the options of an earlier one for
// the same file, so each block lists every pattern.
const noFrameworks = {
    group: ['@nestjs/*', 'drizzle-orm', 'drizzle-orm/*', 'pg'],
    message:
        'domain and application are plain TypeScript: no Nest, Drizzle or pg (nestjs-conventions).',
};

export default [
    ...baseConfig,
    {
        files: ['src/application/**/*.ts'],
        ignores: ['src/**/*.spec.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        noFrameworks,
                        {
                            group: ['**/infrastructure', '**/infrastructure/**'],
                            message:
                                'application never imports infrastructure (nestjs-conventions).',
                        },
                    ],
                },
            ],
        },
    },
    {
        files: ['src/domain/**/*.ts'],
        ignores: ['src/**/*.spec.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        noFrameworks,
                        {
                            group: ['@landed/*', '!@landed/contracts', '!@landed/kernel'],
                            message:
                                'domain may import only @landed/contracts and @landed/kernel (nestjs-conventions).',
                        },
                        {
                            group: [
                                '**/application',
                                '**/application/**',
                                '**/infrastructure',
                                '**/infrastructure/**',
                            ],
                            message:
                                'domain never imports application or infrastructure (nestjs-conventions).',
                        },
                    ],
                },
            ],
        },
    },
];
