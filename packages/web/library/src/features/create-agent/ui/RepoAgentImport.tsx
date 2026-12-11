import type { RepoScan } from '@landed/contracts';
import { Alert, AlertDescription, Button } from '@landed/design-system';
import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
    RepoJobStatus,
    RepoPicker,
    type RepoJobState,
    type RepoPlace,
} from '../../../entities/test-run';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { importedAgentOf } from '../../../shared/lib/scanned-agent';
import { Code } from '../../../shared/ui/Code';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';

export interface RepoAgentImportProps {
    readonly workspaceId: string;
    readonly place: RepoPlace;
    readonly onPlace: (place: RepoPlace) => void;
    readonly scan: RepoScan | null;
    readonly state: RepoJobState;
    readonly onScan: () => void;
    /** The paths of the agent files picked. */
    readonly picked: ReadonlySet<string>;
    readonly onPicked: (picked: ReadonlySet<string>) => void;
}

/**
 * "Import from a repository": a repository (and its worker), "Find agents" reads
 * `.claude/agents/*.md` on its main branch, then each agent file with a checkbox — its name,
 * model and how its tools map, with the tools Landed has no setting for. Agents are copied.
 */
export function RepoAgentImport({
    workspaceId,
    place,
    onPlace,
    scan,
    state,
    onScan,
    picked,
    onPicked,
}: RepoAgentImportProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const listId = useId();
    const running = state.kind === 'running';
    return (
        <div className="flex flex-col gap-4">
            <RepoPicker
                workspaceId={workspaceId}
                value={place}
                onChange={onPlace}
                disabled={running}
            />
            <div className="flex flex-wrap items-center gap-3">
                <Button
                    type="button"
                    variant="secondary"
                    disabled={place.repositoryId === null || place.workerId === null}
                    loading={running}
                    loadingLabel={t('repoImport.scanning')}
                    onClick={onScan}
                >
                    {scan === null ? t('agentImport.scan') : t('repoImport.scanAgain')}
                </Button>
                <span className="text-small text-muted-foreground">{t('repoImport.mainOnly')}</span>
            </div>
            <RepoJobStatus state={state} workingLabel={t('repoImport.scanning')} />
            {scan !== null && scan.agents.length === 0 && (
                <p className="text-muted-foreground">
                    <Trans
                        t={t}
                        i18nKey="agentImport.none"
                        values={{ branch: scan.mainBranch }}
                        components={{ code: <Code /> }}
                    />
                </p>
            )}
            {scan !== null && scan.agents.length > 0 && (
                <div className="flex flex-col gap-2">
                    <h3 id={listId} className="font-medium">
                        {t('agentImport.found', {
                            count: scan.agents.length,
                            branch: scan.mainBranch,
                            commit: scan.headCommit.slice(0, 7),
                        })}
                    </h3>
                    <ul
                        aria-labelledby={listId}
                        className="overflow-hidden rounded-box border border-line"
                    >
                        {scan.agents.map((agent) => {
                            const imported = importedAgentOf(agent);
                            const checkId = `${listId}-${agent.path}`;
                            return (
                                <li
                                    key={agent.path}
                                    className="flex flex-col gap-1.5 border-t border-line px-3.5 py-3 first:border-t-0"
                                >
                                    <div className="flex items-start gap-3">
                                        <input
                                            id={checkId}
                                            type="checkbox"
                                            disabled={imported === undefined}
                                            checked={picked.has(agent.path)}
                                            onChange={(event) => {
                                                const next = new Set(picked);
                                                if (event.target.checked) next.add(agent.path);
                                                else next.delete(agent.path);
                                                onPicked(next);
                                            }}
                                            className={NATIVE_CHOICE}
                                        />
                                        <label
                                            htmlFor={checkId}
                                            className="flex min-w-0 flex-1 cursor-pointer flex-col"
                                        >
                                            <span className="font-semibold [overflow-wrap:anywhere]">
                                                {imported?.input.name ?? agent.path}
                                            </span>
                                            <span className="font-mono text-mono-sm text-muted-foreground [overflow-wrap:anywhere]">
                                                {agent.path}
                                            </span>
                                            {imported !== undefined && (
                                                <span className="text-small text-text-2">
                                                    {t(`model.${imported.input.model}`)} ·{' '}
                                                    {t(`access.${imported.input.filesAccess}`)}
                                                    {imported.input.commands.length > 0 &&
                                                        ` · ${t('agentImport.commands', { count: imported.input.commands.length })}`}
                                                    {imported.input.internet !== 'off' &&
                                                        ` · ${t('agentImport.internet')}`}
                                                    {imported.input.subAgents &&
                                                        ` · ${t('agentImport.subAgents')}`}
                                                </span>
                                            )}
                                        </label>
                                    </div>
                                    {imported === undefined && (
                                        <p className="ml-7 text-small text-warn-text">
                                            {t(`repoImport.skip.${agent.skipped ?? 'notAFile'}`)}
                                        </p>
                                    )}
                                    {imported?.noTools && (
                                        <p className="ml-7 text-small text-muted-foreground">
                                            {t('agentImport.noTools')}
                                        </p>
                                    )}
                                    {imported !== undefined && imported.unknownTools.length > 0 && (
                                        <Alert variant="warn" className="ml-7">
                                            <AlertDescription>
                                                {t('agentImport.unknownTools', {
                                                    tools: imported.unknownTools.join(', '),
                                                })}
                                            </AlertDescription>
                                        </Alert>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    <p className="text-small text-muted-foreground">{t('agentImport.copied')}</p>
                </div>
            )}
        </div>
    );
}
