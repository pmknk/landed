import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import type { FolderChanges } from '../../../shared/lib/folder-changes';

/** The folder's other files that are added, removed or changed, each said in words. */
export function FolderChangesList({ changes }: { readonly changes: FolderChanges }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const rows = [
        ...changes.added.map((path) => ({ path, kind: 'added' as const })),
        ...changes.changed.map((path) => ({ path, kind: 'changed' as const })),
        ...changes.removed.map((path) => ({ path, kind: 'removed' as const })),
    ];
    if (rows.length === 0) {
        return <p className="text-small text-muted-foreground">{t('repoSync.filesSame')}</p>;
    }
    const tone = { added: 'text-ok-text', changed: 'text-mod-text', removed: 'text-err-text' };
    return (
        <ul className="flex flex-col gap-1">
            {rows.map(({ path, kind }) => (
                <li key={path} className="flex items-baseline gap-2 text-small">
                    <span className={`w-20 flex-none font-medium ${tone[kind]}`}>
                        {t(`repoSync.file.${kind}`)}
                    </span>
                    <code className="font-mono text-mono-sm [overflow-wrap:anywhere]">{path}</code>
                </li>
            ))}
        </ul>
    );
}
