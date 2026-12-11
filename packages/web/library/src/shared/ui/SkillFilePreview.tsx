import { Button, CodeView, Markdown } from '@landed/design-system';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';
import { downloadUrl, extensionOf, imageTypeOf, sizeInKb, useObjectUrl } from '../lib/skill-files';

/** The extensions shown as highlighted code. */
export const CODE_EXTENSIONS = new Set([
    'sh',
    'bash',
    'zsh',
    'py',
    'js',
    'mjs',
    'cjs',
    'ts',
    'tsx',
    'jsx',
    'json',
    'yaml',
    'yml',
    'toml',
    'rb',
    'go',
    'rs',
    'sql',
    'html',
    'css',
]);

export interface BinaryFileViewProps {
    readonly workspaceId: string;
    readonly path: string;
    readonly size: number;
    /** The bytes, or the checksum to read them from Landed. */
    readonly source: Uint8Array | { readonly sha256: string };
}

/** A binary file: its size, Download, and a preview when it is an image. */
export function BinaryFileView({ workspaceId, path, size, source }: BinaryFileViewProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const { url, failed } = useObjectUrl(workspaceId, path, source);
    const image = imageTypeOf(path) !== null;
    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
                <span className="text-small text-muted-foreground">
                    {t('preview.binary', { size: sizeInKb(size) })}
                </span>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={url === null}
                    onClick={() => url !== null && downloadUrl(url, path)}
                >
                    <Download aria-hidden="true" className="size-3.5!" />
                    {t('preview.download')}
                </Button>
            </div>
            {failed && <p className="text-small text-err-text">{t('preview.loadFailed')}</p>}
            {image && url !== null && (
                <figure className="flex flex-col gap-1.5">
                    <img
                        src={url}
                        alt={t('preview.imageAlt', { path })}
                        className="max-h-80 max-w-full self-start rounded-box border border-line bg-[repeating-conic-gradient(var(--color-muted-bg)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] object-contain p-2"
                    />
                    <figcaption className="text-caption text-muted-foreground">
                        {t('preview.imageCaption')}
                    </figcaption>
                </figure>
            )}
        </div>
    );
}

export interface TextFileViewProps {
    readonly path: string;
    readonly text: string;
    /** A heading for screen readers and the frame. */
    readonly label: string;
}

/** A text file read-only: Markdown rendered, code highlighted, anything else as plain text. */
export function TextFileView({ path, text, label }: TextFileViewProps) {
    const extension = extensionOf(path);
    if (extension === 'md' || extension === 'markdown') {
        return (
            <section
                aria-label={label}
                className="max-h-[36rem] overflow-auto rounded-box border border-line bg-surface px-5 py-4"
            >
                <Markdown frontmatter={path === 'SKILL.md'}>{text}</Markdown>
            </section>
        );
    }
    return (
        <CodeView
            aria-label={label}
            code={text}
            language={CODE_EXTENSIONS.has(extension) ? extension : null}
            className="max-h-[36rem]"
        />
    );
}
