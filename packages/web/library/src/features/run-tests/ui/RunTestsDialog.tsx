import { useQuery } from '@tanstack/react-query';
import type { TestCase } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { useAnnounce, useApiClient } from '@landed/web-shell';
import { isOnline, workerQueries } from '@landed/web-workers';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentQueries } from '../../../entities/agent';
import { testQueries, useTestMutations } from '../../../entities/test';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

export interface RunTestsDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** The tests to run; machine tests only on their worker. */
    readonly tests: readonly TestCase[];
}

/** The agent a test run picks first: one whose name says QA or test, else the first. */
function defaultAgentId(agents: readonly { id: string; name: string }[]): string {
    return agents.find(({ name }) => /\bqa\b|tester|test/i.test(name))?.id ?? agents[0]?.id ?? '';
}

/**
 * "Run…": the picked tests on a test environment (a skill with `kind: test-environment`), by an
 * agent (the QA agent first), on an online worker — the worker of the machine tests when any is
 * picked. Starts an agent test run whose results show on the tests.
 */
export function RunTestsDialog(props: RunTestsDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[36rem] gap-0 p-0">
                {props.open && <RunTestsForm {...props} close={() => props.onOpenChange(false)} />}
            </DialogContent>
        </Dialog>
    );
}

function RunTestsForm({
    workspaceId,
    tests,
    close,
}: RunTestsDialogProps & { readonly close: () => void }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const { run } = useTestMutations(workspaceId);
    const environments = useQuery(testQueries.environments(api, workspaceId));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const workers = useQuery(workerQueries.list(api, workspaceId));
    const machineWorkers = [
        ...new Set(tests.flatMap(({ workerId }) => (workerId === null ? [] : [workerId]))),
    ];
    const online = (workers.data?.workers ?? []).filter(
        (worker) =>
            isOnline(worker) && (machineWorkers.length === 0 || machineWorkers.includes(worker.id)),
    );
    const envList = environments.data?.environments ?? [];
    const agentList = agents.data?.agents ?? [];
    const [environment, setEnvironment] = useState<string>('');
    const [agentId, setAgentId] = useState<string>('');
    const [workerId, setWorkerId] = useState<string>('');
    const [error, setError] = useState<string | null>(null);
    const envValue = environment || envList[0]?.name || '';
    const agentValue = agentId || defaultAgentId(agentList);
    const workerValue = workerId || online[0]?.id || '';
    const ready = envValue !== '' && agentValue !== '' && workerValue !== '' && tests.length > 0;

    async function submit(): Promise<void> {
        if (!ready || run.isPending) return;
        setError(null);
        try {
            await run.mutateAsync({
                agentId: agentValue,
                workerId: workerValue,
                environment: envValue,
                testKeys: tests.map(({ key }) => key),
                projectId: null,
            });
            announce(t('tests.run.started', { count: tests.length, environment: envValue }), {
                snackbar: 'ok',
            });
            close();
        } catch {
            setError(t('failed'));
        }
    }

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">
                    {t('tests.run.title', { count: tests.length })}
                </DialogTitle>
                <DialogDescription>{t('tests.run.text')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <Field
                    label={t('tests.run.environment')}
                    description={
                        envList.length === 0
                            ? t('tests.run.noEnvironments')
                            : t('tests.run.environmentHint')
                    }
                >
                    <Select value={envValue} onValueChange={setEnvironment}>
                        <SelectTrigger>
                            <SelectValue placeholder={t('tests.run.pick')} />
                        </SelectTrigger>
                        <SelectContent>
                            {envList.map((env) => (
                                <SelectItem key={`${env.place}:${env.name}`} value={env.name}>
                                    {env.name} · {env.url || env.start}
                                    {env.dbChanges === 'forbidden'
                                        ? ` · ${t('tests.env.readOnlyData')}`
                                        : ''}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <Field label={t('tests.run.agent')} description={t('tests.run.agentHint')}>
                    <Select value={agentValue} onValueChange={setAgentId}>
                        <SelectTrigger>
                            <SelectValue placeholder={t('tests.run.pick')} />
                        </SelectTrigger>
                        <SelectContent>
                            {agentList.map((agent) => (
                                <SelectItem key={agent.id} value={agent.id}>
                                    {agent.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <Field
                    label={t('tests.run.worker')}
                    description={
                        machineWorkers.length > 0
                            ? t('tests.run.machineWorker')
                            : online.length === 0
                              ? t('tests.run.noWorker')
                              : undefined
                    }
                >
                    <Select value={workerValue} onValueChange={setWorkerId}>
                        <SelectTrigger>
                            <SelectValue placeholder={t('tests.run.pick')} />
                        </SelectTrigger>
                        <SelectContent>
                            {online.map((worker) => (
                                <SelectItem key={worker.id} value={worker.id}>
                                    {worker.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <div className="flex flex-col gap-1.5">
                    <p className="text-small font-medium">{t('tests.run.selected')}</p>
                    <ul className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                        {tests.map((test) => (
                            <li
                                key={test.id}
                                className="rounded-[6px] bg-muted-bg px-1.5 py-0.5 font-mono text-mono-sm"
                                title={test.title}
                            >
                                {test.key}
                            </li>
                        ))}
                    </ul>
                </div>
                {error !== null && (
                    <Alert variant="err">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="px-6 pb-6">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button type="submit" disabled={!ready} loading={run.isPending}>
                    {t('tests.run.start')}
                </Button>
            </DialogFooter>
        </form>
    );
}
