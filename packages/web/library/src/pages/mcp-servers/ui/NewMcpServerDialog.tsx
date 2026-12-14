import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Agent,
    CreateMcpServerInput,
    isTestRunOver,
    LibraryErrorCode,
    MCP_PREREQUISITES,
    MCP_TEMPLATES,
    McpServerItem,
    McpTemplateCategory,
    McpTransport,
    UpdateAgentInput,
    mcpServerFromTemplate,
    mcpTemplateOf,
    mcpTemplateSecretName,
    type McpTemplate,
    type McpTemplateField,
} from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Badge,
    Button,
    CopyButton,
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    Field,
    Input,
    SegmentedControl,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
    Switch,
} from '@landed/design-system';
import { ApiError, useAnnounce, useApiClient } from '@landed/web-shell';
import { ArrowLeft, CircleCheck, ExternalLink, Search, SquareTerminal, Wrench } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentPath, agentQueries, AGENT_QUERY_ROOT } from '../../../entities/agent';
import {
    MCP_SERVER_QUERY_ROOT,
    McpServerIcon,
    McpTemplateIcon,
    mcpServerQueries,
    mcpServersPath,
    readOnlyToolNames,
} from '../../../entities/mcp-server';
import { TestRunOutcome, TestTarget, useTestRun, type TestPlace } from '../../../entities/test-run';
import { SecretAvailability } from '../../../features/edit-block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';

/** Where the dialog is: the gallery, a template's form, the custom form, or the first test. */
type Step =
    | { readonly kind: 'gallery' }
    | { readonly kind: 'template'; readonly template: McpTemplate }
    | { readonly kind: 'custom' }
    | {
          readonly kind: 'test';
          readonly server: McpServerItem;
          readonly template: McpTemplate | null;
          readonly workerId: string | null;
      };

const LINK = 'text-link underline underline-offset-3';

export interface NewMcpServerDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Opens the server's page. */
    readonly onOpenServer: (server: McpServerItem) => void;
    /**
     * Where it opens: a template's form (its server name prefilled) — "Set up with an API
     * token…" of a server from workers — or, without a template, the gallery.
     */
    readonly initial?: { readonly templateId: string | null; readonly serverName: string } | null;
}

/**
 * "New MCP server": a gallery of ready-made servers (Jira, Linear, GitHub…) and "Custom
 * server". A template asks only for its fields and the names of the worker secrets it reads,
 * then creates the server and tests it on a worker at once; once its tools are listed, it
 * offers to attach it to an agent with the template's filter.
 */
export function NewMcpServerDialog(props: NewMcpServerDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const initialTemplate = mcpTemplateOf(props.initial?.templateId ?? null);
    const firstStep = (): Step =>
        initialTemplate !== undefined && initialTemplate.support === 'ready'
            ? { kind: 'template', template: initialTemplate }
            : { kind: 'gallery' };
    const [step, setStep] = useState<Step>(firstStep);
    useEffect(() => {
        setStep(firstStep());
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a new start on open only
    }, [props.open, props.initial]);
    const wide = step.kind === 'gallery';
    return (
        <Dialog open={props.open} onOpenChange={props.onOpenChange}>
            <DialogContent
                closeLabel={t('close')}
                className={`${wide ? 'max-w-[60rem]' : 'max-w-[40rem]'} gap-0 p-0`}
            >
                {props.open && step.kind === 'gallery' && (
                    <Gallery
                        onPick={(template) => setStep({ kind: 'template', template })}
                        onCustom={() => setStep({ kind: 'custom' })}
                    />
                )}
                {props.open && step.kind === 'template' && (
                    <TemplateForm
                        workspaceId={props.workspaceId}
                        template={step.template}
                        serverName={
                            step.template.id === initialTemplate?.id
                                ? props.initial?.serverName
                                : undefined
                        }
                        onBack={() => setStep({ kind: 'gallery' })}
                        onCreated={(server, workerId) =>
                            setStep({ kind: 'test', server, template: step.template, workerId })
                        }
                    />
                )}
                {props.open && step.kind === 'custom' && (
                    <CustomForm
                        workspaceId={props.workspaceId}
                        onBack={() => setStep({ kind: 'gallery' })}
                        onCreated={(server) => {
                            props.onOpenChange(false);
                            props.onOpenServer(server);
                        }}
                    />
                )}
                {props.open && step.kind === 'test' && (
                    <FirstTest
                        workspaceId={props.workspaceId}
                        created={step.server}
                        template={step.template}
                        workerId={step.workerId}
                        onOpenServer={() => {
                            props.onOpenChange(false);
                            props.onOpenServer(step.server);
                        }}
                        onDone={() => props.onOpenChange(false)}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

const ALL = 'all';

function Gallery({
    onPick,
    onCustom,
}: {
    readonly onPick: (template: McpTemplate) => void;
    readonly onCustom: () => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState<McpTemplateCategory | typeof ALL>(ALL);
    const searchId = useId();
    const shown = useMemo(() => {
        const words = query.trim().toLowerCase();
        return MCP_TEMPLATES.filter(
            (template) =>
                (category === ALL || template.category === category) &&
                (words === '' ||
                    `${template.name} ${template.description} ${t(`mcpTemplates.categories.${template.category}`)}`
                        .toLowerCase()
                        .includes(words)),
        );
    }, [query, category, t]);
    const ready = shown.filter((template) => template.support === 'ready');
    const signIn = shown.filter((template) => template.support !== 'ready');
    const pickById = (id: string | undefined) => {
        const found = MCP_TEMPLATES.find((one) => one.id === id);
        if (found) onPick(found);
    };

    return (
        <>
            <DialogHeader className="gap-1 px-6 pt-6">
                <DialogTitle className="text-h2">{t('mcpServers.newTitle')}</DialogTitle>
                <DialogDescription>{t('mcpTemplates.galleryText')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto px-6 py-5">
                <div className="flex flex-col gap-3">
                    <div className="relative">
                        <label htmlFor={searchId} className="sr-only">
                            {t('mcpTemplates.search')}
                        </label>
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            id={searchId}
                            type="search"
                            value={query}
                            autoComplete="off"
                            placeholder={t('mcpTemplates.searchPlaceholder')}
                            className="pl-9"
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </div>
                    <div
                        role="group"
                        aria-label={t('mcpTemplates.categoriesLabel')}
                        className="flex flex-wrap gap-1.5"
                    >
                        {[ALL, ...McpTemplateCategory.options].map((value) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={category === value}
                                onClick={() =>
                                    setCategory(value as McpTemplateCategory | typeof ALL)
                                }
                                className="rounded-full border border-line px-3 py-1 text-small text-text-2 transition-colors hover:border-line-3 focus-visible:shadow-focus focus-visible:outline-none aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                            >
                                {value === ALL
                                    ? t('mcpTemplates.allCategories')
                                    : t(`mcpTemplates.categories.${value}`)}
                            </button>
                        ))}
                    </div>
                </div>
                <ul className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {ready.map((template) => (
                        <li key={template.id} className="flex">
                            <button
                                type="button"
                                onClick={() => onPick(template)}
                                className="flex w-full items-start gap-3 rounded-panel border border-line bg-background p-3.5 text-left transition-[border-color,box-shadow] hover:border-line-3 focus-visible:shadow-focus focus-visible:outline-none"
                            >
                                <McpTemplateIcon
                                    icon={template.icon}
                                    category={template.category}
                                />
                                <span className="flex min-w-0 flex-1 flex-col gap-1">
                                    <span className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-semibold">{template.name}</span>
                                        {!template.verified && (
                                            <Badge variant="warn">
                                                {t('mcpTemplates.unverified')}
                                            </Badge>
                                        )}
                                    </span>
                                    <span className="line-clamp-2 text-small text-muted-foreground">
                                        {template.description}
                                    </span>
                                    <span className="text-caption text-muted-foreground">
                                        {t(`mcpTemplates.categories.${template.category}`)} ·{' '}
                                        {template.transport === 'http'
                                            ? t('mcpTemplates.hosted')
                                            : t('mcpTemplates.onWorker', {
                                                  command: template.command,
                                              })}
                                    </span>
                                </span>
                            </button>
                        </li>
                    ))}
                    {category === ALL && query.trim() === '' && (
                        <li className="flex">
                            <button
                                type="button"
                                onClick={onCustom}
                                className="flex w-full items-start gap-3 rounded-panel border border-dashed border-line-3 bg-background p-3.5 text-left transition-[border-color,box-shadow] hover:border-primary focus-visible:shadow-focus focus-visible:outline-none"
                            >
                                <McpServerIcon size="sm" />
                                <span className="flex min-w-0 flex-1 flex-col gap-1">
                                    <span className="font-semibold">
                                        {t('mcpTemplates.custom')}
                                    </span>
                                    <span className="text-small text-muted-foreground">
                                        {t('mcpTemplates.customText')}
                                    </span>
                                </span>
                            </button>
                        </li>
                    )}
                </ul>
                {ready.length === 0 && (
                    <p className="text-small text-muted-foreground">
                        {t('mcpTemplates.noMatch')}{' '}
                        <button type="button" className={LINK} onClick={onCustom}>
                            {t('mcpTemplates.custom')}
                        </button>
                    </p>
                )}
                {signIn.length > 0 && (
                    <section className="flex flex-col gap-2">
                        <h3 className="font-medium">{t('mcpTemplates.notSupported')}</h3>
                        <p className="text-small text-muted-foreground">
                            {t('mcpTemplates.notSupportedText')}
                        </p>
                        <ul className="grid gap-2 sm:grid-cols-2">
                            {signIn.map((template) => (
                                <li
                                    key={template.id}
                                    className="flex items-start gap-3 rounded-panel border border-line bg-surface p-3"
                                >
                                    <McpTemplateIcon
                                        icon={template.icon}
                                        category={template.category}
                                        size="sm"
                                        muted
                                    />
                                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                                        <span className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-medium text-text-2">
                                                {template.name}
                                            </span>
                                            <Badge>{t('mcpTemplates.needsSignIn')}</Badge>
                                        </span>
                                        <span className="text-small text-muted-foreground">
                                            {template.note}
                                        </span>
                                        <span className="flex flex-wrap gap-3 text-small">
                                            {template.alternative !== undefined && (
                                                <button
                                                    type="button"
                                                    className={LINK}
                                                    onClick={() => pickById(template.alternative)}
                                                >
                                                    {t('mcpTemplates.useInstead', {
                                                        name:
                                                            MCP_TEMPLATES.find(
                                                                (one) =>
                                                                    one.id === template.alternative,
                                                            )?.name ?? '',
                                                    })}
                                                </button>
                                            )}
                                            <a
                                                href={template.docsUrl}
                                                target="_blank"
                                                rel="noreferrer"
                                                className={LINK}
                                            >
                                                {t('mcpTemplates.docs')}
                                            </a>
                                        </span>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </DialogBody>
        </>
    );
}

/** A copyable shell command, in one line. */
function Command({ text, label }: { readonly text: string; readonly label: string }) {
    return (
        <span className="flex min-w-0 items-center gap-1 rounded-box border border-line bg-surface py-0.5 pr-0.5 pl-2.5">
            <code className="min-w-0 flex-1 truncate font-mono text-mono-sm">{text}</code>
            <CopyButton text={text} label={label} />
        </span>
    );
}

function TemplateHeader({ template }: { readonly template: McpTemplate }) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <div className="flex items-start gap-3">
            <McpTemplateIcon icon={template.icon} category={template.category} size="lg" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <DialogTitle className="flex flex-wrap items-center gap-2 text-h2">
                    {template.name}
                    {template.verified ? (
                        <Badge variant="ok">{t('mcpTemplates.verified')}</Badge>
                    ) : (
                        <Badge variant="warn">{t('mcpTemplates.unverified')}</Badge>
                    )}
                </DialogTitle>
                <DialogDescription>{template.description}</DialogDescription>
                <a
                    href={template.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={`${LINK} text-small`}
                >
                    {t('mcpTemplates.docsOf', { name: template.name })}
                    <ExternalLink aria-hidden="true" className="ml-1 inline size-3" />
                </a>
            </div>
        </div>
    );
}

function FieldInput({
    field,
    value,
    error,
    onChange,
}: {
    readonly field: McpTemplateField;
    readonly value: string;
    readonly error: string | undefined;
    readonly onChange: (value: string) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const switchId = useId();
    const hintId = useId();
    if (field.kind === 'toggle') {
        return (
            <div className="flex items-start gap-3">
                <Switch
                    id={switchId}
                    checked={value !== 'off'}
                    aria-describedby={hintId}
                    className="mt-0.5"
                    onChange={(event) => onChange(event.target.checked ? 'on' : 'off')}
                />
                <div className="flex flex-col gap-0.5">
                    <label htmlFor={switchId} className="font-medium">
                        {field.label}
                    </label>
                    <span id={hintId} className="text-small text-muted-foreground">
                        {field.hint}
                    </span>
                </div>
            </div>
        );
    }
    return (
        <Field
            label={field.label}
            description={field.hint}
            error={error}
            required={field.required}
            requiredLabel={t('mcpTemplates.required')}
        >
            <Input
                value={value}
                type={field.kind === 'email' ? 'email' : field.kind === 'url' ? 'url' : 'text'}
                autoComplete="off"
                spellCheck={false}
                placeholder={field.placeholder}
                className={field.kind === 'email' ? undefined : 'font-mono'}
                onChange={(event) => onChange(event.target.value)}
            />
        </Field>
    );
}

function TemplateForm({
    workspaceId,
    template,
    serverName,
    onBack,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly template: McpTemplate;
    /** The server name to start with; the template's own when not given. */
    readonly serverName?: string | undefined;
    readonly onBack: () => void;
    readonly onCreated: (server: McpServerItem, workerId: string | null) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const [name, setName] = useState(serverName ?? template.serverName);
    const [values, setValues] = useState<Record<string, string>>(() =>
        Object.fromEntries(template.fields.map((field) => [field.key, field.initial])),
    );
    const [secretNames, setSecretNames] = useState<Record<string, string>>(() =>
        Object.fromEntries(template.secrets.map((secret) => [secret.key, secret.suggested])),
    );
    const [place, setPlace] = useState<TestPlace>({ workerId: null, projectId: null });
    const [missing, setMissing] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const create = useMutation({
        mutationFn: (input: CreateMcpServerInput) =>
            api.post(mcpServersPath(workspaceId), input, McpServerItem),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT }),
    });

    async function submit(): Promise<void> {
        setError(null);
        setMissing(null);
        const made = mcpServerFromTemplate({
            templateId: template.id,
            name,
            values,
            secretNames: Object.fromEntries(
                Object.entries(secretNames).filter(([, value]) => value.trim() !== ''),
            ),
        });
        if ('problem' in made) {
            if (made.problem.kind === 'missingField') setMissing(made.problem.field);
            else setError(t('mcpTemplates.invalid'));
            return;
        }
        try {
            const server = await create.mutateAsync(made.settings);
            onCreated(server, place.workerId);
        } catch (failure) {
            setError(
                failure instanceof ApiError &&
                    failure.code === LibraryErrorCode.enum.McpServerNameTaken
                    ? t('mcpServer.nameTaken')
                    : failure instanceof ApiError && failure.status === 400
                      ? t('mcpTemplates.invalid')
                      : t('failed'),
            );
        }
    }

    const textFields = template.fields.filter((field) => field.kind !== 'toggle');
    const toggles = template.fields.filter((field) => field.kind === 'toggle');

    return (
        <form
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <DialogHeader className="gap-3 px-6 pt-6">
                <TemplateHeader template={template} />
            </DialogHeader>
            <DialogBody className="flex max-h-[62vh] flex-col gap-5 overflow-y-auto px-6 py-5">
                <Field
                    label={t('mcpServer.name')}
                    description={t('mcpServer.nameHint')}
                    error={
                        /^[a-z](?:[a-z0-9]|-(?=[a-z0-9]))*$/.test(name.trim()) &&
                        name.trim() !== 'landed'
                            ? undefined
                            : t('mcpServer.nameRule')
                    }
                >
                    <Input
                        value={name}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        onChange={(event) => setName(event.target.value)}
                    />
                </Field>
                {textFields.map((field) => (
                    <FieldInput
                        key={field.key}
                        field={field}
                        value={values[field.key] ?? ''}
                        error={missing === field.key ? t('mcpTemplates.fieldMissing') : undefined}
                        onChange={(value) => setValues((was) => ({ ...was, [field.key]: value }))}
                    />
                ))}
                {toggles.map((field) => (
                    <FieldInput
                        key={field.key}
                        field={field}
                        value={values[field.key] ?? field.initial}
                        error={undefined}
                        onChange={(value) => setValues((was) => ({ ...was, [field.key]: value }))}
                    />
                ))}

                {template.secrets.length > 0 && (
                    <section className="flex flex-col gap-3 rounded-box border border-line p-4">
                        <h3 className="font-medium">{t('mcpTemplates.secrets')}</h3>
                        <p className="text-small text-muted-foreground">
                            {t('mcpTemplates.secretsText')}
                        </p>
                        {template.secrets.map((secret) => {
                            const secretName = mcpTemplateSecretName(secret, secretNames);
                            return (
                                <div key={secret.key} className="flex flex-col gap-2">
                                    <Field
                                        label={secret.label}
                                        description={
                                            secret.prefix === ''
                                                ? t('mcpTemplates.secretName')
                                                : t('mcpTemplates.secretNamePrefix', {
                                                      prefix: secret.prefix.trim(),
                                                  })
                                        }
                                    >
                                        <Input
                                            value={secretNames[secret.key] ?? ''}
                                            autoComplete="off"
                                            spellCheck={false}
                                            className="font-mono"
                                            onChange={(event) =>
                                                setSecretNames((was) => ({
                                                    ...was,
                                                    [secret.key]: event.target.value.toUpperCase(),
                                                }))
                                            }
                                        />
                                    </Field>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Command
                                            text={`landed secret set ${secretName}`}
                                            label={t('mcpTemplates.copyCommand')}
                                        />
                                        <SecretAvailability
                                            workspaceId={workspaceId}
                                            name={secretName}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                        {template.token !== null && (
                            <div className="flex flex-col gap-1.5 rounded-box bg-surface p-3">
                                <span className="text-small font-medium">
                                    {t('mcpTemplates.getToken')}{' '}
                                    <a
                                        href={template.token.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className={LINK}
                                    >
                                        {t('mcpTemplates.tokenLink')}
                                        <ExternalLink
                                            aria-hidden="true"
                                            className="ml-1 inline size-3"
                                        />
                                    </a>
                                </span>
                                <ol className="ml-4 list-decimal text-small text-text-2">
                                    {template.token.steps.map((line) => (
                                        <li key={line}>{line}</li>
                                    ))}
                                </ol>
                            </div>
                        )}
                    </section>
                )}

                {template.prerequisites.length > 0 && (
                    <section className="flex flex-col gap-2">
                        <h3 className="flex items-center gap-1.5 font-medium">
                            <Wrench aria-hidden="true" className="size-4 text-muted-foreground" />
                            {t('mcpTemplates.prerequisites')}
                        </h3>
                        <ul className="flex flex-col gap-1.5">
                            {template.prerequisites.map((id) => {
                                const need = MCP_PREREQUISITES[id];
                                return (
                                    <li
                                        key={id}
                                        className="flex flex-wrap items-center gap-2 text-small"
                                    >
                                        <a
                                            href={need.installUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            className={LINK}
                                        >
                                            {need.label}
                                        </a>
                                        <span className="text-muted-foreground">
                                            {t('mcpTemplates.checkWith')}
                                        </span>
                                        <code className="font-mono text-mono-sm">{need.check}</code>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}
                {template.note !== '' && (
                    <p className="text-small text-muted-foreground">{template.note}</p>
                )}
                <section className="flex flex-col gap-2 rounded-box border border-line bg-surface px-3.5 py-3">
                    <h3 className="flex items-center gap-1.5 font-medium">
                        <SquareTerminal
                            aria-hidden="true"
                            className="size-4 text-muted-foreground"
                        />
                        {t('mcpTemplates.testOn')}
                    </h3>
                    <TestTarget workspaceId={workspaceId} value={place} onChange={setPlace} />
                </section>
                {error && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={onBack}>
                    <ArrowLeft aria-hidden="true" className="size-3.5!" />
                    {t('mcpTemplates.back')}
                </Button>
                <Button type="submit" loading={create.isPending} loadingLabel="">
                    {place.workerId === null
                        ? t('mcpTemplates.create')
                        : t('mcpTemplates.createAndTest')}
                </Button>
            </DialogFooter>
        </form>
    );
}

/** The server just made from a template: its first "Test connection", then "Attach to an agent". */
function FirstTest({
    workspaceId,
    created,
    template,
    workerId,
    onOpenServer,
    onDone,
}: {
    readonly workspaceId: string;
    readonly created: McpServerItem;
    readonly template: McpTemplate | null;
    readonly workerId: string | null;
    readonly onOpenServer: () => void;
    readonly onDone: () => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const announce = useAnnounce();
    const queryClient = useQueryClient();
    const test = useTestRun(workspaceId);
    const server = useQuery(mcpServerQueries.detail(api, workspaceId, created.id));
    const agents = useQuery(agentQueries.list(api, workspaceId));
    const [place, setPlace] = useState<TestPlace>({ workerId, projectId: null });
    const [started, setStarted] = useState(false);
    const live = server.data ?? created;

    function start(): void {
        if (place.workerId === null) return;
        const { name, transport, command, args, url, env, headers } = created;
        setStarted(true);
        test.start({
            kind: 'listTools',
            workerId: place.workerId,
            projectId: null,
            server: { name, transport, command, args, url, env, headers },
            mcpServerId: created.id,
        });
    }
    useEffect(() => {
        if (!started && workerId !== null) start();
        // Once, when the step opens with a worker picked.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const over = test.run !== undefined && isTestRunOver(test.run.state);
    const runId = test.run?.id;
    useEffect(() => {
        if (over) void server.refetch();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [over, runId]);
    const listed =
        over && test.run?.state === 'finished' && live.tools !== null && live.toolsError === null;

    return (
        <>
            <DialogHeader className="gap-1 px-6 pt-6">
                <div className="flex items-center gap-3">
                    {template ? (
                        <McpTemplateIcon
                            icon={template.icon}
                            category={template.category}
                            size="lg"
                        />
                    ) : (
                        <McpServerIcon size="lg" />
                    )}
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <DialogTitle className="text-h2">
                            {t('mcpTemplates.createdTitle', { name: created.name })}
                        </DialogTitle>
                        <DialogDescription>{t('mcpTemplates.createdText')}</DialogDescription>
                    </div>
                </div>
            </DialogHeader>
            <DialogBody className="flex max-h-[62vh] flex-col gap-4 overflow-y-auto px-6 py-5">
                <section className="flex flex-col gap-2 rounded-box border border-line bg-surface px-3.5 py-3">
                    <TestTarget
                        workspaceId={workspaceId}
                        value={place}
                        onChange={setPlace}
                        disabled={test.running}
                    />
                    <div className="flex flex-wrap items-center gap-3">
                        <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={place.workerId === null || test.running}
                            loading={test.running}
                            loadingLabel={t('mcpServer.testing')}
                            onClick={start}
                        >
                            {started ? t('mcpTemplates.testAgain') : t('mcpServer.testButton')}
                        </Button>
                    </div>
                    {test.failure !== null && (
                        <p role="alert" className="text-small text-err-text">
                            {t(`testRun.startFailed.${test.failure}`)}
                        </p>
                    )}
                    {test.run && !listed && <TestRunOutcome run={test.run} showData={false} />}
                    {over && live.toolsError !== null && (
                        <Alert variant="err">
                            <AlertDescription>
                                <span className="font-semibold">
                                    {t('mcpTemplates.testFailed')}
                                </span>{' '}
                                {live.toolsError}
                            </AlertDescription>
                        </Alert>
                    )}
                    {listed && live.tools !== null && (
                        <p
                            role="status"
                            className="flex items-center gap-2 text-small text-ok-text"
                        >
                            <CircleCheck aria-hidden="true" className="size-4" />
                            {t('mcpTemplates.testWorked', {
                                count: live.tools.length,
                                readOnly: readOnlyToolNames(live).length,
                            })}
                        </p>
                    )}
                </section>
                {listed && agents.data !== undefined && (
                    <AttachToAgent
                        workspaceId={workspaceId}
                        server={live}
                        template={template}
                        agents={agents.data.agents}
                        onAttached={(agent) => {
                            void queryClient.invalidateQueries({ queryKey: AGENT_QUERY_ROOT });
                            announce(
                                t('mcpTemplates.attached', {
                                    server: live.name,
                                    agent: agent.name,
                                }),
                                { snackbar: 'ok' },
                            );
                        }}
                    />
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={onOpenServer}>
                    {t('mcpTemplates.openServer')}
                </Button>
                <Button type="button" onClick={onDone}>
                    {t('mcpTemplates.done')}
                </Button>
            </DialogFooter>
        </>
    );
}

type Filter = 'readOnly' | 'all';

function AttachToAgent({
    workspaceId,
    server,
    template,
    agents,
    onAttached,
}: {
    readonly workspaceId: string;
    readonly server: McpServerItem;
    readonly template: McpTemplate | null;
    readonly agents: readonly Agent[];
    readonly onAttached: (agent: Agent) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const agentLabel = useId();
    const readOnly = readOnlyToolNames(server);
    const [agentId, setAgentId] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>(
        template?.defaultFilter === 'readOnly' && readOnly.length > 0 ? 'readOnly' : 'all',
    );
    const [done, setDone] = useState<string[]>([]);
    const attach = useMutation({
        mutationFn: (agent: Agent) =>
            api.put(
                agentPath(workspaceId, agent.id),
                UpdateAgentInput.parse({
                    ...agent,
                    mcpServers: [
                        ...agent.mcpServers.filter(({ serverId }) => serverId !== server.id),
                        filter === 'readOnly'
                            ? { serverId: server.id, mode: 'only', tools: readOnly }
                            : { serverId: server.id, mode: 'all', tools: [] },
                    ],
                    version: agent.version,
                }),
                Agent,
            ),
    });
    const free = agents.filter(
        (agent) =>
            !done.includes(agent.id) &&
            !agent.mcpServers.some(({ serverId }) => serverId === server.id),
    );
    const picked = free.find((agent) => agent.id === agentId);

    return (
        <section className="flex flex-col gap-3 rounded-box border border-line p-4">
            <h3 className="font-medium">{t('mcpTemplates.attachTitle')}</h3>
            <p className="text-small text-muted-foreground">{t('mcpTemplates.attachText')}</p>
            {free.length === 0 && done.length === 0 ? (
                <p className="text-small text-muted-foreground">{t('mcpTemplates.noAgents')}</p>
            ) : (
                <>
                    <div className="flex items-center gap-2">
                        <span
                            id={agentLabel}
                            className="w-16 flex-none text-small text-muted-foreground"
                        >
                            {t('mcpTemplates.agent')}
                        </span>
                        <Select value={agentId ?? ''} onValueChange={setAgentId}>
                            <SelectTrigger aria-labelledby={agentLabel} className="min-w-0 flex-1">
                                <SelectValue placeholder={t('mcpTemplates.pickAgent')} />
                            </SelectTrigger>
                            <SelectContent>
                                {free.map((agent) => (
                                    <SelectItem key={agent.id} value={agent.id}>
                                        {agent.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <SegmentedControl
                        legend={t('mcpTemplates.filter')}
                        value={filter}
                        onValueChange={(value) =>
                            setFilter(value === 'readOnly' ? 'readOnly' : 'all')
                        }
                        options={[
                            {
                                value: 'readOnly',
                                label: t('mcpTemplates.filterReadOnly', { count: readOnly.length }),
                                disabled: readOnly.length === 0,
                            },
                            {
                                value: 'all',
                                label: t('mcpTemplates.filterAll', {
                                    count: server.tools?.length ?? 0,
                                }),
                            },
                        ]}
                    />
                    {readOnly.length === 0 && (
                        <p className="text-small text-muted-foreground">
                            {t('mcpTemplates.noReadOnlyHints')}
                        </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                        <Button
                            type="button"
                            size="sm"
                            disabled={picked === undefined}
                            loading={attach.isPending}
                            loadingLabel=""
                            onClick={() => {
                                if (picked === undefined) return;
                                attach.mutate(picked, {
                                    onSuccess: (agent) => {
                                        setDone((was) => [...was, agent.id]);
                                        setAgentId(null);
                                        onAttached(agent);
                                    },
                                });
                            }}
                        >
                            {t('mcpTemplates.attach')}
                        </Button>
                        {attach.isError && (
                            <span role="alert" className="text-small text-err-text">
                                {t('failed')}
                            </span>
                        )}
                    </div>
                    {done.length > 0 && (
                        <ul className="flex flex-col gap-1 text-small">
                            {done.map((id) => (
                                <li key={id} className="flex items-center gap-2 text-ok-text">
                                    <CircleCheck aria-hidden="true" className="size-4" />
                                    {t('mcpTemplates.attachedTo', {
                                        agent: agents.find((agent) => agent.id === id)?.name ?? '',
                                    })}
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
        </section>
    );
}

/** "Custom server": its name and how it is reached; the rest on its page. */
function CustomForm({
    workspaceId,
    onBack,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly onBack: () => void;
    readonly onCreated: (server: McpServerItem) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const [name, setName] = useState('');
    const [transport, setTransport] = useState<McpTransport>('stdio');
    const [command, setCommand] = useState('');
    const [args, setArgs] = useState('');
    const [url, setUrl] = useState('');
    const [error, setError] = useState<string | null>(null);
    const create = useMutation({
        mutationFn: (input: CreateMcpServerInput) =>
            api.post(mcpServersPath(workspaceId), input, McpServerItem),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: MCP_SERVER_QUERY_ROOT }),
    });

    async function submit(): Promise<void> {
        setError(null);
        const input = CreateMcpServerInput.safeParse({
            name,
            description: '',
            transport,
            command: transport === 'stdio' ? command : '',
            args: transport === 'stdio' && args.trim() !== '' ? args.trim().split(/\s+/) : [],
            url: transport === 'http' ? url : '',
            env: [],
            headers: [],
            readOnlyTools: [],
            templateId: null,
        });
        if (!input.success) {
            setError(t('mcpServer.nameRule'));
            return;
        }
        try {
            onCreated(await create.mutateAsync(input.data));
        } catch (failure) {
            setError(
                failure instanceof ApiError &&
                    failure.code === LibraryErrorCode.enum.McpServerNameTaken
                    ? t('mcpServer.nameTaken')
                    : t('failed'),
            );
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
                <DialogTitle className="text-h2">{t('mcpTemplates.custom')}</DialogTitle>
                <DialogDescription>{t('mcpServers.newText')}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-5 px-6 py-5">
                <Field label={t('mcpServer.name')} description={t('mcpServer.nameHint')}>
                    <Input
                        value={name}
                        autoComplete="off"
                        spellCheck={false}
                        className="font-mono"
                        placeholder="my-server"
                        onChange={(event) => setName(event.target.value)}
                    />
                </Field>
                <SegmentedControl
                    legend={t('mcp.transport')}
                    value={transport}
                    onValueChange={(value) => setTransport(McpTransport.parse(value))}
                    options={McpTransport.options.map((value) => ({
                        value,
                        label: t(`mcp.transports.${value}`),
                    }))}
                />
                {transport === 'stdio' ? (
                    <>
                        <Field label={t('mcp.command')}>
                            <Input
                                value={command}
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono"
                                placeholder="npx"
                                onChange={(event) => setCommand(event.target.value)}
                            />
                        </Field>
                        <Field label={t('mcp.args')} description={t('mcpServers.argsHint')}>
                            <Input
                                value={args}
                                autoComplete="off"
                                spellCheck={false}
                                className="font-mono"
                                placeholder="-y some-mcp-server"
                                onChange={(event) => setArgs(event.target.value)}
                            />
                        </Field>
                    </>
                ) : (
                    <Field label={t('mcp.url')}>
                        <Input
                            value={url}
                            autoComplete="off"
                            spellCheck={false}
                            className="font-mono"
                            placeholder="https://mcp.example.com/mcp"
                            onChange={(event) => setUrl(event.target.value)}
                        />
                    </Field>
                )}
                {error && (
                    <Alert variant="err" role="alert">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
            </DialogBody>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={onBack}>
                    <ArrowLeft aria-hidden="true" className="size-3.5!" />
                    {t('mcpTemplates.back')}
                </Button>
                <Button
                    type="submit"
                    disabled={name.trim() === ''}
                    loading={create.isPending}
                    loadingLabel=""
                >
                    {t('mcpServers.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
