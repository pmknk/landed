import {
    AGENT_TEMPLATES,
    AgentTemplate,
    agentDefaults,
    type Agent,
    CreateAgentInput,
} from '@landed/contracts';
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
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { Bot, File, FolderOpen, Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AgentIcon } from '../../../entities/agent';
import { useRepoScan, type RepoPlace } from '../../../entities/test-run';
import { importedAgentOf } from '../../../shared/lib/scanned-agent';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { ChoiceCard } from '../../../shared/ui/ChoiceCard';
import { NATIVE_CHOICE } from '../../../shared/ui/text-styles';
import { useCreateAgent } from '../api/create-agent.mutation';
import { RepoAgentImport } from './RepoAgentImport';

/** Where a new agent starts from; "Describe it" is not there yet. */
const Start = { Describe: 'describe', Copy: 'copy', Import: 'import', Blank: 'blank' } as const;
type Start = (typeof Start)[keyof typeof Start];

const TEMPLATES = AgentTemplate.options;

export interface NewAgentDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once the agent exists, e.g. to open its editor. */
    readonly onCreated: (agent: Agent) => void;
}

/**
 * "New agent": where it starts from — "Copy a Landed agent" (Spec writer, Coder, Reviewer, Test
 * writer, chosen below) or "Start blank"; "Describe it" and "Import from a repository" are
 * shown as coming soon. "Import from a repository" copies `.claude/agents/*.md` files from a
 * repository's main branch. "Create agent" saves it at once and hands it on, to open its editor.
 */
export function NewAgentDialog({
    workspaceId,
    open,
    onOpenChange,
    onCreated,
}: NewAgentDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[42rem] gap-0 p-0">
                {open && (
                    <NewAgentForm
                        workspaceId={workspaceId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewAgentForm({
    workspaceId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly close: () => void;
    readonly onCreated: (agent: Agent) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const create = useCreateAgent(workspaceId);
    const startName = useId();
    const templateName = useId();
    const [start, setStart] = useState<Start>(Start.Copy);
    const [template, setTemplate] = useState<AgentTemplate>(AgentTemplate.enum.reviewer);
    const [failed, setFailed] = useState<'failed' | 'partly' | null>(null);
    const [place, setPlace] = useState<RepoPlace>({ repositoryId: null, workerId: null });
    const repoScan = useRepoScan(workspaceId);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [importing, setImporting] = useState(false);
    const pickedAgents = (repoScan.scan?.agents ?? []).filter(({ path }) => picked.has(path));

    /** Copies every agent file picked, one by one. */
    async function importFromRepository(): Promise<void> {
        if (importing || pickedAgents.length === 0) return;
        setImporting(true);
        const made: Agent[] = [];
        try {
            for (const scanned of pickedAgents) {
                const imported = importedAgentOf(scanned);
                const input = imported && CreateAgentInput.safeParse(imported.input);
                if (!input?.success) throw new Error('invalid agent file');
                made.push(await create.mutateAsync(input.data));
            }
            announce(t('agentImport.imported', { count: made.length }), { snackbar: 'ok' });
            close();
            const only = made.length === 1 ? made[0] : undefined;
            if (only !== undefined) onCreated(only);
        } catch {
            setFailed(made.length > 0 ? 'partly' : 'failed');
        } finally {
            setImporting(false);
        }
    }

    async function submit(): Promise<void> {
        if (create.isPending) return;
        setFailed(null);
        if (start === Start.Import) return importFromRepository();
        const input: CreateAgentInput =
            start === Start.Copy
                ? {
                      ...AGENT_TEMPLATES[template],
                      tools: [],
                      skills: [],
                      instructionRefs: [],
                      mcpServers: [],
                      template,
                  }
                : { ...agentDefaults(), name: t('newAgent.blankName'), template: null };
        try {
            const agent = await create.mutateAsync(input);
            announce(t('newAgent.created', { name: agent.name }), { snackbar: 'ok' });
            close();
            onCreated(agent);
        } catch {
            setFailed('failed');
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
                <DialogTitle className="text-h2">{t('newAgent.title')}</DialogTitle>
                <DialogDescription>{t('newAgent.description')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
                    <legend className="mb-2.5 font-medium">{t('newAgent.startFrom')}</legend>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                        <ChoiceCard
                            name={startName}
                            value={Start.Describe}
                            checked={start === Start.Describe}
                            onChoose={() => setStart(Start.Describe)}
                            icon={Sparkles}
                            tone="bg-info-bg text-info-text"
                            title={t('newAgent.describe')}
                            text={t('newAgent.describeText')}
                            soonLabel={t('soon')}
                        />
                        <ChoiceCard
                            name={startName}
                            value={Start.Copy}
                            checked={start === Start.Copy}
                            onChoose={() => setStart(Start.Copy)}
                            icon={Bot}
                            title={t('newAgent.copy')}
                            text={t('newAgent.copyText')}
                        />
                        <ChoiceCard
                            name={startName}
                            value={Start.Import}
                            checked={start === Start.Import}
                            onChoose={() => setStart(Start.Import)}
                            icon={FolderOpen}
                            title={t('newAgent.import')}
                            text={t('newAgent.importText')}
                        />
                        <ChoiceCard
                            name={startName}
                            value={Start.Blank}
                            checked={start === Start.Blank}
                            onChoose={() => setStart(Start.Blank)}
                            icon={File}
                            title={t('newAgent.blank')}
                            text={t('newAgent.blankText')}
                        />
                    </div>
                </fieldset>
                {start === Start.Copy && (
                    <fieldset className="m-0 min-w-0 border-0 p-0">
                        <legend className="mb-2 font-medium">{t('newAgent.template')}</legend>
                        <div className="overflow-hidden rounded-box border border-line">
                            {TEMPLATES.map((key) => {
                                const settings = AGENT_TEMPLATES[key];
                                return (
                                    <label
                                        key={key}
                                        className="flex cursor-pointer items-start gap-3 border-t border-line px-3.5 py-2.5 first:border-t-0 hover:bg-muted-bg has-checked:bg-muted-bg"
                                    >
                                        <input
                                            type="radio"
                                            name={templateName}
                                            value={key}
                                            checked={template === key}
                                            onChange={() => setTemplate(key)}
                                            className={`${NATIVE_CHOICE} mt-2.5`}
                                        />
                                        <AgentIcon template={key} />
                                        <span className="flex min-w-0 flex-col">
                                            <span className="font-semibold">{settings.name}</span>
                                            <span className="text-small text-muted-foreground">
                                                {t(`model.${settings.model}`)} ·{' '}
                                                {t(`access.${settings.filesAccess}`)} ·{' '}
                                                {settings.description}
                                            </span>
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>
                )}
                {start === Start.Import && (
                    <RepoAgentImport
                        workspaceId={workspaceId}
                        place={place}
                        onPlace={setPlace}
                        scan={repoScan.scan}
                        state={repoScan.state}
                        onScan={() => {
                            if (place.repositoryId === null || place.workerId === null) return;
                            setPicked(new Set());
                            repoScan.start({
                                repositoryId: place.repositoryId,
                                workerId: place.workerId,
                            });
                        }}
                        picked={picked}
                        onPicked={setPicked}
                    />
                )}
                {failed && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>
                            {failed === 'partly' ? t('agentImport.partly') : t('failed')}
                        </AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button
                    type="submit"
                    disabled={start === Start.Import && pickedAgents.length === 0}
                    loading={create.isPending || importing}
                    loadingLabel=""
                >
                    {start === Start.Import
                        ? t('agentImport.import', { count: pickedAgents.length })
                        : t('newAgent.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
