import { Button } from '@landed/design-system';
import { CircleAlert } from 'lucide-react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { PROJECTS_NAMESPACE } from '../i18n/projects-messages';
import type { PickNotice } from '../lib/pick-notice';

/** What the folder dialog left to say: not a repository, its root to use, or why it failed. */
export function PickNoticeLine({
    notice,
    workerName,
    onUseRoot,
}: {
    readonly notice: PickNotice;
    readonly workerName: string;
    readonly onUseRoot: (root: string, mainBranch: string | null) => void;
}) {
    const { t } = useTranslation(PROJECTS_NAMESPACE);
    if (notice.kind === 'repoRoot') {
        return (
            <div
                role="status"
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-ctl border border-line bg-muted-bg px-3 py-2 text-small text-text-2"
            >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span>{t('chooseFolder.insideRepo')}</span>
                    <span className="text-foreground">
                        {t('chooseFolder.useRoot')}{' '}
                        <code className="font-mono text-mono-sm">
                            <PathWithBreaks path={notice.root} />
                        </code>
                        ?
                    </span>
                </span>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onUseRoot(notice.root, notice.mainBranch)}
                >
                    {t('chooseFolder.useRootButton')}
                </Button>
            </div>
        );
    }
    const message =
        notice.kind === 'notGit'
            ? t('chooseFolder.notGit')
            : notice.kind === 'failed'
              ? notice.error === null
                  ? t('chooseFolder.failed', { worker: workerName })
                  : t('chooseFolder.failedWith', { worker: workerName, error: notice.error })
              : t(
                    notice.kind === 'offline'
                        ? 'chooseFolder.offlineNow'
                        : `chooseFolder.${notice.kind}`,
                    { worker: workerName },
                );
    return (
        <p role="alert" className="flex items-start gap-1.5 text-small text-err-text">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{message}</span>
        </p>
    );
}

/** A path that may wrap after each separator, never inside a folder's name. */
function PathWithBreaks({ path }: { readonly path: string }) {
    const parts = path.split(/(?<=[\\/])/);
    return (
        <>
            {parts.map((part, at) => (
                <Fragment key={at}>
                    {part}
                    {at < parts.length - 1 && <wbr />}
                </Fragment>
            ))}
        </>
    );
}
