import nx from '@nx/eslint-plugin';
import baseConfig from '../../../eslint.config.mjs';
import { fsdBoundaries } from '../../../tools/eslint/fsd-boundaries.mjs';

// Accessibility is a hard requirement: every jsx-a11y rule that Nx's React config turns on is
// raised from `warn` to `error`, options kept.
const raiseA11yToError = (configs) =>
    configs.map((config) =>
        config.rules
            ? {
                  ...config,
                  rules: Object.fromEntries(
                      Object.entries(config.rules).map(([name, setting]) => {
                          if (!name.startsWith('jsx-a11y/')) return [name, setting];
                          const [level, ...options] = Array.isArray(setting) ? setting : [setting];
                          const off = level === 'off' || level === 0;
                          return [name, off ? setting : ['error', ...options]];
                      }),
                  ),
              }
            : config,
    );

export default [
    ...raiseA11yToError(nx.configs['flat/react']),
    ...baseConfig,
    // Feature-Sliced Design layers and slices (react-conventions §1).
    ...fsdBoundaries(import.meta.dirname),
];
