declare const process: { readonly env: { readonly NODE_ENV?: string } };

/**
 * Whether this is a development build, for warnings a developer should see and a reader
 * should not. Bundlers replace `process.env.NODE_ENV`; without a bundler or `process` it
 * counts as production.
 */
export function isDevelopment(): boolean {
    try {
        return process.env.NODE_ENV !== 'production';
    } catch {
        return false;
    }
}
