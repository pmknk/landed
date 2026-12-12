import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageSummary } from '@landed/contracts';
import {
    Alert,
    AlertDescription,
    Button,
    Dialog,
    DialogBody,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@landed/design-system';
import { ApiError, TranslatedCodeEditor, useApiClient } from '@landed/web-shell';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PAGE_QUERY_ROOT, pageApiPath, pageQueries } from '../../../entities/page';
import { PAGES_NAMESPACE } from '../../../shared/i18n/pages-messages';

/** A page made in Landed: its index.html and page.json, saved as a new version. */
export function EditPageDialog({
    workspaceId,
    page,
    open,
    onOpenChange,
}: {
    readonly workspaceId: string;
    readonly page: PageSummary;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
}) {
    const { t } = useTranslation(PAGES_NAMESPACE);
    const api = useApiClient();
    const queryClient = useQueryClient();
    const content = useQuery(pageQueries.content(api, workspaceId, page.id));
    const [html, setHtml] = useState('');
    const [pageJson, setPageJson] = useState('');
    const [failed, setFailed] = useState<string | null>(null);
    useEffect(() => {
        if (content.data) {
            setHtml(content.data.html);
            setPageJson(content.data.pageJson);
        }
    }, [content.data]);
    const save = useMutation({
        mutationFn: () =>
            api.put(
                `${pageApiPath(workspaceId, page.id)}/content`,
                { html, pageJson },
                PageSummary,
            ),
        onSettled: () => queryClient.invalidateQueries({ queryKey: PAGE_QUERY_ROOT }),
    });
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent closeLabel={t('add.close')} className="max-w-[48rem] gap-0 p-0">
                <DialogHeader className="px-6 pt-5">
                    <DialogTitle className="text-h2">
                        {t('edit.title', { title: page.title })}
                    </DialogTitle>
                </DialogHeader>
                <DialogBody className="flex flex-col gap-3 px-6 py-4">
                    <div className="grid gap-1.5">
                        <span id="edit-page-html" className="text-small font-medium">
                            index.html
                        </span>
                        <TranslatedCodeEditor
                            fieldLabel="index.html"
                            aria-labelledby="edit-page-html"
                            value={html}
                            onValueChange={setHtml}
                            language="plain"
                            languageLabel="HTML"
                            minHeight="12rem"
                            maxHeight="24rem"
                        />
                    </div>
                    <div className="grid gap-1.5">
                        <span id="edit-page-json" className="text-small font-medium">
                            page.json
                        </span>
                        <TranslatedCodeEditor
                            fieldLabel="page.json"
                            aria-labelledby="edit-page-json"
                            value={pageJson}
                            onValueChange={setPageJson}
                            language="json"
                            minHeight="6rem"
                            maxHeight="14rem"
                        />
                    </div>
                    <p className="text-small text-muted-foreground">{t('edit.hint')}</p>
                    {failed && (
                        <Alert variant="err">
                            <AlertDescription>{failed}</AlertDescription>
                        </Alert>
                    )}
                </DialogBody>
                <DialogFooter className="border-t border-line px-6 py-3.5">
                    <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                        {t('add.cancel')}
                    </Button>
                    <Button
                        type="button"
                        disabled={save.isPending || !content.data}
                        onClick={() =>
                            save.mutate(undefined, {
                                onSuccess: () => onOpenChange(false),
                                onError: (error) =>
                                    setFailed(
                                        error instanceof ApiError &&
                                            typeof (error.body as { message?: unknown })
                                                ?.message === 'string'
                                            ? String((error.body as { message: string }).message)
                                            : t('add.failed'),
                                    ),
                            })
                        }
                    >
                        {t('edit.save')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
