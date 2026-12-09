import baseConfig from '../../../eslint.config.mjs';

export default [
    ...baseConfig,
    {
        files: ['src/**/*.{ts,tsx}'],
        ignores: ['src/**/*.spec.{ts,tsx}'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            group: [
                                '@nestjs/*',
                                'react',
                                'react/*',
                                'drizzle-orm',
                                'drizzle-orm/*',
                                'zod',
                                'zod/*',
                                '@landed/*',
                            ],
                            message:
                                'packages/shared/kernel is plain TypeScript: no Nest, React, Drizzle, zod or @landed/* (nestjs-conventions).',
                        },
                    ],
                },
            ],
        },
    },
];
