const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { BannerPlugin } = require('webpack');
const { join } = require('path');

// The CLI is a bundled node build in dist/apps/cli, run as `landed` through the `bin` of its
// generated package.json, or with `npm run landed -- <command>` from a checkout.
module.exports = {
    output: {
        path: join(__dirname, '../../dist/apps/cli'),
        clean: true,
        ...(process.env.NODE_ENV !== 'production' && {
            devtoolModuleFilenameTemplate: '[absolute-resource-path]',
        }),
    },
    plugins: [
        new NxAppWebpackPlugin({
            target: 'node',
            compiler: 'tsc',
            main: './src/main.ts',
            tsConfig: './tsconfig.app.json',
            optimization: false,
            outputHashing: 'none',
            generatePackageJson: true,
            sourceMap: true,
        }),
        new BannerPlugin({ banner: '#!/usr/bin/env node', raw: true, entryOnly: true }),
    ],
};
