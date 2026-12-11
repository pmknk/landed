import { Link } from '@tanstack/react-router';
import type { Block, BlockKind } from '@landed/contracts';
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    Input,
} from '@landed/design-system';
import { BlockIcon, blockSummary } from '@landed/web-library';
import { Plus, Search } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PIPELINE_NAMESPACE } from '../../../shared/i18n/pipeline-messages';

export interface BlockPickerProps {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    /** Only blocks of this kind ("Script", "API"); every block for "From Blocks". */
    readonly kind: BlockKind | null;
    readonly blocks: readonly Block[];
    readonly onPick: (block: Block) => void;
}

/**
 * Picks a library block to put on the map: a search and the workspace's blocks (of one kind,
 * or all), each with its kind, name and what it does; "Create a block" leads to Blocks.
 */
export function BlockPicker({ open, onOpenChange, kind, blocks, onPick }: BlockPickerProps) {
    const { t } = useTranslation(PIPELINE_NAMESPACE);
    const searchId = useId();
    const [query, setQuery] = useState('');
    const words = query.trim().toLowerCase();
    const shown = blocks.filter(
        (block) =>
            (kind === null || block.kind === kind) &&
            (words === '' ||
                block.name.toLowerCase().includes(words) ||
                block.description.toLowerCase().includes(words)),
    );
    const title = kind === null ? t('picker.title') : t(`picker.titleOf.${kind}`);

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) setQuery('');
                onOpenChange(next);
            }}
        >
            <DialogContent closeLabel={t('picker.close')} className="max-w-[34rem] gap-0 p-0">
                <DialogHeader className="gap-1 px-5 pt-5 pb-3">
                    <DialogTitle className="text-h2">{title}</DialogTitle>
                    <DialogDescription>
                        {kind === 'subpipeline'
                            ? t('picker.flowDescription')
                            : t('picker.description')}
                    </DialogDescription>
                </DialogHeader>
                <div className="px-5 pb-3">
                    <label htmlFor={searchId} className="sr-only">
                        {t('picker.search')}
                    </label>
                    <div className="relative">
                        <Search
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                            id={searchId}
                            type="search"
                            value={query}
                            placeholder={t('picker.search')}
                            autoComplete="off"
                            className="ps-8"
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </div>
                </div>
                <DialogBody className="border-t border-line">
                    <ul aria-label={title} className="flex flex-col gap-1 px-3 py-2">
                        {shown.map((block) => (
                            <li key={block.id}>
                                <button
                                    type="button"
                                    className="flex w-full items-center gap-3 rounded-box px-2 py-2 text-left hover:bg-surface focus-visible:shadow-focus focus-visible:outline-none"
                                    onClick={() => {
                                        onPick(block);
                                        setQuery('');
                                    }}
                                >
                                    <BlockIcon look={block.kind} size="sm" />
                                    <span className="flex min-w-0 flex-1 flex-col">
                                        <span className="font-semibold">{block.name}</span>
                                        <span className="truncate font-mono text-mono-sm text-muted-foreground">
                                            {blockSummary(block)}
                                        </span>
                                    </span>
                                    <span className="text-small text-muted-foreground">
                                        {t(`kind.${block.kind}`)}
                                    </span>
                                </button>
                            </li>
                        ))}
                        {shown.length === 0 && (
                            <li className="px-2 py-6 text-center text-muted-foreground">
                                {words === ''
                                    ? t(`picker.empty.${kind ?? 'all'}`)
                                    : t('picker.noMatch')}
                            </li>
                        )}
                    </ul>
                </DialogBody>
                <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3">
                    <span className="text-small text-muted-foreground">{t('picker.missing')}</span>
                    <Link
                        to={kind === 'subpipeline' ? '/flows' : '/blocks'}
                        className="inline-flex items-center gap-1 text-small font-medium text-link underline underline-offset-3"
                    >
                        <Plus aria-hidden="true" className="size-3.5" />
                        {kind === 'subpipeline' ? t('picker.createFlow') : t('picker.create')}
                    </Link>
                </div>
            </DialogContent>
        </Dialog>
    );
}
