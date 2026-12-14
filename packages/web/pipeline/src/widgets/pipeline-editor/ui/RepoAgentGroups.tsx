import type { RepoAgentRef } from '@landed/contracts';
import { SelectGroup, SelectItem, SelectLabel, SelectSeparator } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useRepoAgents } from '../model/useRepoAgents';

/** Where the agent picker's repository agents come from. */
export interface RepoAgentPlace {
    readonly workspaceId: string;
    /** The project's repositories, by key; null on a flow's map (any repository). */
    readonly repositoryKeys: readonly string[] | null;
}

const PREFIX = 'repo:';

/** A repository agent as the picker's value: `repo:<key>/<name>`. */
export const repoAgentValue = (ref: RepoAgentRef): string => `${PREFIX}${ref.repoKey}/${ref.name}`;

/** The repository agent a picker value names; null for a Landed agent's id. */
export function repoAgentOfValue(value: string): RepoAgentRef | null {
    if (!value.startsWith(PREFIX)) return null;
    const rest = value.slice(PREFIX.length);
    const slash = rest.indexOf('/');
    return slash < 1 ? null : { repoKey: rest.slice(0, slash), name: rest.slice(slash + 1) };
}

/**
 * The agent picker's "From repository: <name>" groups: each of the project's repositories'
 * `.claude/agents/*.md` as its main branch has them (the library's index, which workers fill).
 * While it loads it says so; a repository no online worker has says the list is from the last
 * scan; the block's own repository agent is kept even when the list no longer has it. A
 * repository agent that Landed has a copy of says so: the Landed one, listed first, is the one
 * to pick.
 */
export function RepoAgentGroups({
    place,
    current,
    separated,
}: {
    readonly place: RepoAgentPlace;
    readonly current: RepoAgentRef | null;
    /** Whether Landed agents come before, so a line goes between. */
    readonly separated: boolean;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const groups = useRepoAgents(place.workspaceId, place.repositoryKeys);
    if (groups === undefined) {
        return (
            <>
                {separated && <SelectSeparator />}
                <SelectGroup>
                    <SelectLabel>{t('inspector.repoAgentsLoading')}</SelectLabel>
                    {current !== null && (
                        <SelectItem value={repoAgentValue(current)}>{current.name}</SelectItem>
                    )}
                </SelectGroup>
            </>
        );
    }
    const listed = (key: string, name: string) =>
        groups.some(
            ({ repoKey, agents }) => repoKey === key && agents.some((a) => a.name === name),
        );
    const extra = current !== null && !listed(current.repoKey, current.name) ? current : null;
    return (
        <>
            {groups.map((group, index) => {
                const agents =
                    extra !== null && extra.repoKey === group.repoKey
                        ? [...group.agents, { name: extra.name, description: '', landedCopy: null }]
                        : group.agents;
                return (
                    <SelectGroup key={group.repoKey}>
                        {(separated || index > 0) && <SelectSeparator />}
                        <SelectLabel className="normal-case tracking-normal">
                            {t('inspector.repoAgentsGroup', { repository: group.repoName })}
                        </SelectLabel>
                        {group.offline && (
                            <SelectLabel className="font-normal normal-case tracking-normal text-warn-text">
                                {t('inspector.repoAgentsOffline')}
                            </SelectLabel>
                        )}
                        {agents.length === 0 && (
                            <SelectLabel className="font-normal normal-case tracking-normal">
                                {t('inspector.repoAgentsNone')}
                            </SelectLabel>
                        )}
                        {agents.map((agent) => (
                            <SelectItem
                                key={agent.name}
                                value={repoAgentValue({ repoKey: group.repoKey, name: agent.name })}
                            >
                                {agent.description
                                    ? t('inspector.repoAgentOption', {
                                          name: agent.name,
                                          description: agent.description,
                                      })
                                    : agent.name}
                                {agent.landedCopy !== null &&
                                    ` · ${t('inspector.repoAgentLandedCopy', { name: agent.landedCopy })}`}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                );
            })}
            {extra !== null && !groups.some(({ repoKey }) => repoKey === extra.repoKey) && (
                <SelectGroup>
                    <SelectSeparator />
                    <SelectLabel className="normal-case tracking-normal">
                        {t('inspector.repoAgentsGroup', { repository: extra.repoKey })}
                    </SelectLabel>
                    <SelectItem value={repoAgentValue(extra)}>{extra.name}</SelectItem>
                </SelectGroup>
            )}
        </>
    );
}
