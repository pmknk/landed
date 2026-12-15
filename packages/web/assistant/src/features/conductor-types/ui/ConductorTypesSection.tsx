import { useQuery } from '@tanstack/react-query';
import {
    DEFAULT_CONDUCTOR_LIMITS,
    type ConductorMode,
    type ConductorTypeSettings,
    type Role,
} from '@landed/contracts';
import {
    Button,
    Checkbox,
    Input,
    SegmentedControl,
    SettingsSection,
    SettingsSectionBody,
    SettingsSectionFooter,
    Switch,
} from '@landed/design-system';
import { useApiClient } from '@landed/web-shell';
import { Compass } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { conductorQueries, useSaveConductorTypes } from '../../../entities/conductor';
import { cx } from '../../../shared/lib/cx';

export interface ConductorTypesSectionProps {
    readonly workspaceId: string;
    readonly projectId: string;
    /** The project's ticket types, by name. */
    readonly ticketTypes: readonly string[];
    readonly role: Role | undefined;
}

const MODES: readonly { value: ConductorMode; label: string; hint: string }[] = [
    {
        value: 'approve',
        label: 'Approve plan',
        hint: 'Default. The Planner proposes; nothing runs until you approve. Replans wait for you too.',
    },
    {
        value: 'auto',
        label: 'Auto',
        hint: 'The plan runs at once. Replans are applied and logged with the reason.',
    },
    {
        value: 'autoConfirmAgents',
        label: 'Auto, but confirm new agents',
        hint: 'Runs on its own unless the plan or a replan needs a draft agent.',
    },
];

const fresh = (type: string): ConductorTypeSettings => ({
    type,
    mode: 'approve',
    limits: { ...DEFAULT_CONDUCTOR_LIMITS },
    allowDraftAgents: true,
    useTests: true,
});

/**
 * Project settings › Ticket types › Dynamic (Conductor): which ticket types a Planner plans
 * (a ticket of that type started from the normal UI goes through Conductor too), with the
 * mode, the limits, draft agents and tests. Owners and Admins change it.
 */
export function ConductorTypesSection({
    workspaceId,
    projectId,
    ticketTypes,
    role,
}: ConductorTypesSectionProps) {
    const api = useApiClient();
    const stored = useQuery(conductorQueries.types(api, workspaceId, projectId));
    const save = useSaveConductorTypes(workspaceId, projectId);
    const canEdit = role === 'Owner' || role === 'Admin';
    const [types, setTypes] = useState<ConductorTypeSettings[]>([]);
    const [picked, setPicked] = useState<string | null>(null);
    const id = useId();
    useEffect(() => {
        if (stored.data) setTypes(stored.data);
    }, [stored.data]);
    const current = picked ?? ticketTypes[0] ?? null;
    const settings = types.find((one) => one.type === current) ?? null;
    const update = (change: Partial<ConductorTypeSettings>) =>
        setTypes((now) => now.map((one) => (one.type === current ? { ...one, ...change } : one)));
    const limit = (key: keyof ConductorTypeSettings['limits'], value: string) => {
        if (settings === null) return;
        const number = Number(value);
        if (!Number.isFinite(number)) return;
        update({ limits: { ...settings.limits, [key]: number } });
    };
    return (
        <SettingsSection
            title="Pipeline per ticket type · Dynamic (Conductor)"
            description="Dynamic is a pipeline mode next to the fixed ones: a Planner reads each ticket of the type and builds its own steps from your agents, skills and tests. Its settings say how much it may decide alone and its limits; at a limit the run waits for you, in every mode."
        >
            <SettingsSectionBody>
                <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
                    <ul aria-label="Ticket types" className="flex flex-col gap-1">
                        {ticketTypes.map((type) => {
                            const dynamic = types.some((one) => one.type === type);
                            return (
                                <li key={type}>
                                    <button
                                        type="button"
                                        aria-current={type === current ? 'true' : undefined}
                                        onClick={() => setPicked(type)}
                                        className={cx(
                                            'flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-start text-body',
                                            type === current
                                                ? 'bg-info-bg font-medium shadow-[0_0_0_1px_var(--info-line)]'
                                                : 'hover:bg-muted-bg',
                                        )}
                                    >
                                        {type}
                                        <span
                                            className={cx(
                                                'flex items-center gap-1 text-small',
                                                dynamic ? 'text-tile-4-text' : 'text-faint',
                                            )}
                                        >
                                            {dynamic ? (
                                                <Compass aria-hidden="true" className="size-3" />
                                            ) : null}
                                            {dynamic ? 'Dynamic' : 'fixed'}
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    {current === null ? (
                        <p className="text-body text-muted-foreground">
                            The project has no ticket types.
                        </p>
                    ) : (
                        <div className="flex flex-col gap-4">
                            <SegmentedControl
                                legend={`Pipeline for ${current} tickets`}
                                value={settings === null ? 'fixed' : 'dynamic'}
                                onValueChange={(value) =>
                                    setTypes((now) =>
                                        value === 'dynamic'
                                            ? [
                                                  ...now.filter((one) => one.type !== current),
                                                  fresh(current),
                                              ]
                                            : now.filter((one) => one.type !== current),
                                    )
                                }
                                options={[
                                    {
                                        value: 'fixed',
                                        label: 'Fixed pipeline (pick rules)',
                                        disabled: !canEdit,
                                    },
                                    {
                                        value: 'dynamic',
                                        label: 'Dynamic (Conductor)',
                                        disabled: !canEdit,
                                    },
                                ]}
                            />
                            {settings === null ? (
                                <p className="text-body text-muted-foreground">
                                    {current} tickets get a pipeline by the project’s pick rules.
                                    One ticket can still be opened in Conductor from its page.
                                </p>
                            ) : (
                                <>
                                    <fieldset className="flex flex-col gap-1.5" disabled={!canEdit}>
                                        <legend className="mb-1 text-label">Mode</legend>
                                        {MODES.map((mode) => (
                                            <label
                                                key={mode.value}
                                                className={cx(
                                                    'flex gap-3 rounded-[8px] px-3 py-2',
                                                    settings.mode === mode.value && 'bg-info-bg/60',
                                                )}
                                            >
                                                <input
                                                    type="radio"
                                                    name={`${id}-mode`}
                                                    checked={settings.mode === mode.value}
                                                    onChange={() => update({ mode: mode.value })}
                                                    className="mt-1 accent-[var(--primary)]"
                                                />
                                                <span className="flex flex-col">
                                                    <span className="text-body font-medium">
                                                        {mode.label}
                                                    </span>
                                                    <span className="text-small text-muted-foreground">
                                                        {mode.hint}
                                                    </span>
                                                </span>
                                            </label>
                                        ))}
                                    </fieldset>
                                    <fieldset
                                        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
                                        disabled={!canEdit}
                                    >
                                        <legend className="mb-1 text-label">Limits</legend>
                                        {(
                                            [
                                                ['maxSteps', 'Max steps', ''],
                                                ['maxReplans', 'Max replans', ''],
                                                ['budgetUsd', 'Budget per ticket', 'USD'],
                                                ['maxMinutes', 'Max time', 'min'],
                                            ] as const
                                        ).map(([key, label, unit]) => (
                                            <label
                                                key={key}
                                                className="flex flex-col gap-1 text-small text-muted-foreground"
                                            >
                                                {label}
                                                <span className="flex items-center gap-1">
                                                    <Input
                                                        type="number"
                                                        value={String(settings.limits[key])}
                                                        onChange={(event) =>
                                                            limit(key, event.target.value)
                                                        }
                                                        min={key === 'maxReplans' ? 0 : 1}
                                                        step={key === 'budgetUsd' ? 0.5 : 1}
                                                    />
                                                    {unit ? <span>{unit}</span> : null}
                                                </span>
                                            </label>
                                        ))}
                                        <p className="col-span-full text-small text-muted-foreground">
                                            Counted for the plan and replans together. At a limit
                                            the run stops and waits for you, in every mode.
                                        </p>
                                    </fieldset>
                                    <label className="flex items-start gap-3">
                                        <Switch
                                            checked={settings.allowDraftAgents}
                                            onChange={(event) =>
                                                update({ allowDraftAgents: event.target.checked })
                                            }
                                            disabled={!canEdit}
                                        />
                                        <span className="flex flex-col">
                                            <span className="text-body font-medium">
                                                May propose draft agents
                                            </span>
                                            <span className="text-small text-muted-foreground">
                                                When no agent fits a step. A draft lives in this
                                                ticket only; an Owner or Admin can save it to the
                                                Library after a run.
                                            </span>
                                        </span>
                                    </label>
                                    <label className="flex items-start gap-3">
                                        <Checkbox
                                            checked={settings.useTests}
                                            onChange={(event) =>
                                                update({ useTests: event.target.checked })
                                            }
                                            disabled={!canEdit}
                                        />
                                        <span className="flex flex-col">
                                            <span className="text-body font-medium">
                                                Add Write tests and Run tests when the area has
                                                tests
                                            </span>
                                            <span className="text-small text-muted-foreground">
                                                It picks related tests by link, changed code and
                                                area, and says why.
                                            </span>
                                        </span>
                                    </label>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </SettingsSectionBody>
            {canEdit ? (
                <SettingsSectionFooter>
                    {save.isSuccess ? (
                        <span className="me-auto text-body text-ok-text">Saved</span>
                    ) : null}
                    {save.isError ? (
                        <span className="me-auto text-body text-err-text">
                            {save.error.message}
                        </span>
                    ) : null}
                    <Button onClick={() => save.mutate(types)} loading={save.isPending}>
                        Save
                    </Button>
                </SettingsSectionFooter>
            ) : null}
        </SettingsSection>
    );
}
