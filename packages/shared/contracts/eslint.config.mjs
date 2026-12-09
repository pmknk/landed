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
                            // Relative imports and zod only: everything else is forbidden.
                            regex: '^(?!\\.|zod(/|$))',
                            message:
                                'packages/shared/contracts may import only zod.',
                        },
                    ],
                },
            ],
        },
    },
];
