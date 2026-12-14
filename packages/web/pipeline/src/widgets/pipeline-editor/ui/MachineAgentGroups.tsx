import type { MachineAgentRef } from '@landed/contracts';
import { SelectGroup, SelectItem, SelectLabel, SelectSeparator } from '@landed/design-system';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';
import { useMachineAgents } from '../model/useMachineAgents';

const PREFIX = 'machine:';

/** A machine agent as the picker's value: `machine:<name>`. */
export const machineAgentValue = (ref: MachineAgentRef): string => `${PREFIX}${ref.name}`;

/** The machine agent a picker value names; null for any other value. */
export function machineAgentOfValue(value: string): MachineAgentRef | null {
    if (!value.startsWith(PREFIX)) return null;
    const name = value.slice(PREFIX.length);
    return name === '' ? null : { name };
}

/** The section heading of the agent picker, as the library groups show theirs. */
export function PickerSection({ label }: { readonly label: string }) {
    return (
        <SelectLabel className="text-[0.6875rem] font-semibold tracking-wide text-muted-foreground uppercase">
            {label}
        </SelectLabel>
    );
}

/**
 * The agent picker's "Machines" section: the agent files of the workers' machines
 * (`~/.claude/agents/*.md`), one per name, with the workers that have it. The block's own
 * machine agent is kept even when no worker lists it now.
 */
export function MachineAgentGroups({
    workspaceId,
    current,
}: {
    readonly workspaceId: string;
    readonly current: MachineAgentRef | null;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const agents = useMachineAgents(workspaceId);
    const listed = agents ?? [];
    const extra =
        current !== null && !listed.some(({ name }) => name === current.name) ? current : null;
    return (
        <SelectGroup>
            <SelectSeparator />
            <PickerSection label={t('inspector.machineAgentsSection')} />
            {agents === undefined && (
                <SelectLabel className="font-normal normal-case tracking-normal">
                    {t('inspector.machineAgentsLoading')}
                </SelectLabel>
            )}
            {agents !== undefined && listed.length === 0 && extra === null && (
                <SelectLabel className="font-normal normal-case tracking-normal">
                    {t('inspector.machineAgentsNone')}
                </SelectLabel>
            )}
            {listed.map((agent) => (
                <SelectItem key={agent.name} value={machineAgentValue({ name: agent.name })}>
                    {t('inspector.machineAgentOption', {
                        name: agent.name,
                        workers: agent.workers.join(', '),
                    })}
                </SelectItem>
            ))}
            {extra !== null && (
                <SelectItem value={machineAgentValue(extra)}>{extra.name}</SelectItem>
            )}
        </SelectGroup>
    );
}

/** Which workers have the block's machine agent, or that none reports it. */
export function MachineAgentWhere({
    workspaceId,
    agent,
}: {
    readonly workspaceId: string;
    readonly agent: MachineAgentRef;
}) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const agents = useMachineAgents(workspaceId);
    if (agents === undefined) return null;
    const found = agents.find(({ name }) => name === agent.name);
    const path = `~/.claude/agents/${agent.name}.md`;
    return found === undefined ? (
        <p role="note" className="text-small text-warn-text">
            {t('inspector.machineAgentNowhere', { path })}
        </p>
    ) : (
        <p className="text-small text-text-2">
            {t('inspector.machineAgentWorkers', { workers: found.workers.join(', ') })}
        </p>
    );
}
