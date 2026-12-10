import { parseCurl, type Block, type CurlImportResult } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@landed/design-system';
import { useAnnounce } from '@landed/web-shell';
import { CircleAlert, KeyRound } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { BLOCK_LOOK, shortUrl } from '../../../entities/block';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { ChoiceCard } from '../../../shared/ui/ChoiceCard';
import { Code } from '../../../shared/ui/Code';
import { CODE_TEXTAREA } from '../../../shared/ui/text-styles';
import { useCreateBlock } from '../api/create-block.mutation';
import { newHttpBlock, newMcpBlock, newScriptBlock, newSubPipelineBlock } from '../model/new-block';

/** What kind of block to make. */
const Kind = { Http: 'http', Script: 'script', Mcp: 'mcp', SubPipeline: 'subPipeline' } as const;
type Kind = (typeof Kind)[keyof typeof Kind];

export interface NewBlockDialogProps {
    readonly workspaceId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Once the block exists, e.g. to open its editor. */
    readonly onCreated: (block: Block) => void;
}

/**
 * "New block": what kind — "API request" (with "Paste a curl command", read as it is pasted:
 * the request it makes, the inputs its placeholders name and the worker secrets its tokens
 * become), "Script", "Tool from an MCP server" or "Sub-pipeline".
 * "Create block" saves it at once and hands it on, to open its editor.
 */
export function NewBlockDialog({
    workspaceId,
    open,
    onOpenChange,
    onCreated,
}: NewBlockDialogProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('close')} className="max-w-[42rem] gap-0 p-0">
                {open && (
                    <NewBlockForm
                        workspaceId={workspaceId}
                        close={() => onOpenChange(false)}
                        onCreated={onCreated}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function NewBlockForm({
    workspaceId,
    close,
    onCreated,
}: {
    readonly workspaceId: string;
    readonly close: () => void;
    readonly onCreated: (block: Block) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const announce = useAnnounce();
    const create = useCreateBlock(workspaceId);
    const kindName = useId();
    const curlId = useId();
    const curlHintId = useId();
    const curlReadId = useId();
    const [kind, setKind] = useState<Kind>(Kind.Http);
    const [curl, setCurl] = useState('');
    const [failed, setFailed] = useState(false);
    const parsed: CurlImportResult | null = curl.trim() === '' ? null : parseCurl(curl);

    async function submit(): Promise<void> {
        if (create.isPending) return;
        if (kind === Kind.Http && parsed !== null && !parsed.ok) return;
        setFailed(false);
        const input =
            kind === Kind.Script
                ? newScriptBlock(
                      { name: t('newBlock.scriptName'), okLabel: t('newBlock.okLabel') },
                      t('newBlock.scriptCode'),
                  )
                : kind === Kind.Mcp
                  ? newMcpBlock({ name: t('newBlock.mcpName'), okLabel: t('newBlock.okLabel') })
                  : kind === Kind.SubPipeline
                    ? newSubPipelineBlock({
                          name: t('newBlock.subPipelineName'),
                          okLabel: t('newBlock.doneLabel'),
                      })
                    : newHttpBlock(
                          { name: t('newBlock.httpName'), okLabel: t('newBlock.okLabel') },
                          parsed?.ok ? parsed.value : null,
                      );
        try {
            const block = await create.mutateAsync(input);
            announce(t('newBlock.created', { name: block.name }), { snackbar: 'ok' });
            close();
            onCreated(block);
        } catch {
            setFailed(true);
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
                <DialogTitle className="text-h2">{t('newBlock.title')}</DialogTitle>
                <DialogDescription>{t('newBlock.description')}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-5 px-6 py-5">
                {failed && (
                    <Alert variant="err">
                        <AlertDescription>{t('failed')}</AlertDescription>
                    </Alert>
                )}
                <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
                    <legend className="mb-2.5 font-medium">{t('newBlock.kind')}</legend>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                        <ChoiceCard
                            name={kindName}
                            value={Kind.Http}
                            checked={kind === Kind.Http}
                            onChoose={() => setKind(Kind.Http)}
                            icon={BLOCK_LOOK.http.icon}
                            tone={BLOCK_LOOK.http.tone}
                            title={t('newBlock.http')}
                            text={t('newBlock.httpText')}
                        />
                        <ChoiceCard
                            name={kindName}
                            value={Kind.Script}
                            checked={kind === Kind.Script}
                            onChoose={() => setKind(Kind.Script)}
                            icon={BLOCK_LOOK.script.icon}
                            tone={BLOCK_LOOK.script.tone}
                            title={t('newBlock.script')}
                            text={t('newBlock.scriptText')}
                        />
                        <ChoiceCard
                            name={kindName}
                            value={Kind.Mcp}
                            checked={kind === Kind.Mcp}
                            onChoose={() => setKind(Kind.Mcp)}
                            icon={BLOCK_LOOK.tool.icon}
                            tone={BLOCK_LOOK.tool.tone}
                            title={t('newBlock.mcp')}
                            text={t('newBlock.mcpText')}
                        />
                        <ChoiceCard
                            name={kindName}
                            value={Kind.SubPipeline}
                            checked={kind === Kind.SubPipeline}
                            onChoose={() => setKind(Kind.SubPipeline)}
                            icon={BLOCK_LOOK.subPipeline.icon}
                            tone={BLOCK_LOOK.subPipeline.tone}
                            title={t('newBlock.subPipeline')}
                            text={t('newBlock.subPipelineText')}
                        />
                    </div>
                </fieldset>
                {kind === Kind.Http && (
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={curlId} className="font-medium">
                            {t('newBlock.curl')}{' '}
                            <span className="font-normal text-muted-foreground">
                                {t('newBlock.optional')}
                            </span>
                        </label>
                        <textarea
                            id={curlId}
                            rows={4}
                            value={curl}
                            spellCheck={false}
                            autoComplete="off"
                            placeholder={t('newBlock.curlPlaceholder')}
                            aria-describedby={`${curlHintId} ${curlReadId}`}
                            aria-invalid={parsed !== null && !parsed.ok ? true : undefined}
                            className={CODE_TEXTAREA}
                            onChange={(event) => setCurl(event.target.value)}
                        />
                        <p id={curlHintId} className="text-small text-muted-foreground">
                            {t('newBlock.curlHint')}
                        </p>
                        <div id={curlReadId} aria-live="polite">
                            {parsed !== null && !parsed.ok && (
                                <p className="flex items-start gap-1.5 text-small text-err-text">
                                    <CircleAlert
                                        aria-hidden="true"
                                        className="mt-0.5 size-3.5 shrink-0"
                                    />
                                    {t(`newBlock.curlError.${parsed.reason}`)}
                                </p>
                            )}
                            {parsed?.ok && (
                                <div className="flex flex-col gap-2 rounded-box border border-line bg-surface px-3.5 py-3 text-small">
                                    <p className="font-mono text-mono-sm [overflow-wrap:anywhere]">
                                        <span className="font-semibold">
                                            {parsed.value.request.method}
                                        </span>{' '}
                                        {shortUrl(parsed.value.request.url)}
                                    </p>
                                    <p className="text-text-2">
                                        {t('newBlock.curlRead', {
                                            count: parsed.value.request.headers.length,
                                        })}
                                        {parsed.value.inputs.length > 0 &&
                                            ` ${t('newBlock.curlInputs', {
                                                names: parsed.value.inputs
                                                    .map(({ name }) => name)
                                                    .join(', '),
                                            })}`}
                                    </p>
                                    {parsed.value.secrets.map((secret) => (
                                        <p
                                            key={secret}
                                            className="flex items-start gap-1.5 text-warn-text"
                                        >
                                            <KeyRound
                                                aria-hidden="true"
                                                className="mt-0.5 size-3.5 shrink-0"
                                            />
                                            <span>
                                                <Trans
                                                    t={t}
                                                    i18nKey="newBlock.curlSecret"
                                                    values={{ secret }}
                                                    components={{ code: <Code /> }}
                                                />
                                            </span>
                                        </p>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
            <DialogFooter className="border-t border-line px-6 py-4">
                <Button type="button" variant="secondary" onClick={close}>
                    {t('cancel')}
                </Button>
                <Button
                    type="submit"
                    loading={create.isPending}
                    loadingLabel=""
                    disabled={kind === Kind.Http && parsed !== null && !parsed.ok}
                >
                    {t('newBlock.create')}
                </Button>
            </DialogFooter>
        </form>
    );
}
