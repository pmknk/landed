import { Badge } from '@landed/design-system';
import type { ItemFile } from '@landed/contracts';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { TextDiff } from '../../../shared/ui/TextDiff';
import type { ComparedPath } from '../model/file-compare';

export interface FileDiffListProps {
    /** Each path across two copies: the one there now first, the incoming one second. */
    readonly compared: readonly ComparedPath[];
    /** What the two copies are called: `hortus` and `Landed`. */
    readonly labels: readonly [string, string];
    /** The list's accessible name. */
    readonly label: string;
}

/**
 * Two copies of an item compared file by file: every path with what happens to it — the same,
 * changed, only in one — and, for a changed text file, its line diff (the version diff) in a
 * disclosure. Binary files compare by checksum.
 */
export function FileDiffList({ compared, labels, label }: FileDiffListProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <ul
            aria-label={label}
            className="flex flex-col divide-y divide-line rounded-box border border-line"
        >
            {compared.map(({ path, files, same }) => {
                const [before, after] = files;
                return (
                    <li key={path} className="flex flex-col gap-2 px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                                {path}
                            </span>
                            <FileState before={before} after={after} same={same} labels={labels} />
                        </div>
                        {!same && before !== undefined && after !== undefined && (
                            <FileChange before={before} after={after} path={path} />
                        )}
                    </li>
                );
            })}
            {compared.length === 0 && (
                <li className="px-3 py-2.5 text-small text-muted-foreground">
                    {t('transfer.noFiles')}
                </li>
            )}
        </ul>
    );
}

function FileState({
    before,
    after,
    same,
    labels,
}: {
    readonly before: ItemFile | undefined;
    readonly after: ItemFile | undefined;
    readonly same: boolean;
    readonly labels: readonly [string, string];
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    if (same) return <Badge>{t('transfer.same')}</Badge>;
    if (before === undefined) {
        return <Badge variant="ok">{t('transfer.onlyIn', { place: labels[1] })}</Badge>;
    }
    if (after === undefined) {
        return <Badge variant="err">{t('transfer.onlyIn', { place: labels[0] })}</Badge>;
    }
    return <Badge variant="warn">{t('transfer.changed')}</Badge>;
}

function FileChange({
    before,
    after,
    path,
}: {
    readonly before: ItemFile;
    readonly after: ItemFile;
    readonly path: string;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const modeChanged = before.executable !== after.executable;
    const textChanged =
        before.blob === null && after.blob === null && before.content !== after.content;
    return (
        <div className="flex flex-col gap-1.5">
            {modeChanged && (
                <p className="text-small text-text-2">
                    {after.executable
                        ? t('transfer.becomesExecutable')
                        : t('transfer.notExecutable')}
                </p>
            )}
            {(before.blob !== null || after.blob !== null) && !modeChanged && (
                <p className="text-small text-text-2">{t('transfer.binaryDiffers')}</p>
            )}
            {textChanged && (
                <details className="group">
                    <summary className="cursor-pointer text-small text-link underline-offset-3 hover:underline focus-visible:rounded-[4px] focus-visible:shadow-focus focus-visible:outline-none">
                        {t('transfer.showDiff', { path })}
                    </summary>
                    <TextDiff before={before.content} after={after.content} className="mt-2" />
                </details>
            )}
        </div>
    );
}
