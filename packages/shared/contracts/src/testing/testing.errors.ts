import { z } from 'zod';

/** The codes the tests routes answer besides the generic ones. */
export const TestingErrorCode = z.enum([
    'TestNotFound',
    'TestKeyTaken',
    'InvalidTest',
    'TestChanged',
]);
export type TestingErrorCode = z.infer<typeof TestingErrorCode>;
