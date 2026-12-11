import { ChevronDown, ChevronRight, File, FileImage, Folder, SquareTerminal } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../i18n/library-messages';
import { imageTypeOf, sizeInKb } from '../lib/skill-files';

/** One file the tree lists: its path in the skill folder and what it is. */
export interface TreeFile {
    readonly path: string;
    readonly size: number;
    readonly binary: boolean;
    readonly executable: boolean;
}

/** What is selected in the tree: a file, or a folder (`''` for the skill's own folder). */
export type TreeSelection =
    | { readonly kind: 'file'; readonly path: string }
    | { readonly kind: 'folder'; readonly path: string };

interface FolderNode {
    readonly name: string;
    /** From the skill folder, without a trailing `/`; `''` for the skill folder itself. */
    readonly path: string;
    readonly folders: FolderNode[];
    readonly files: TreeFile[];
}

/** The folders every path implies, and the extra (empty) ones, as a tree. */
function treeOf(files: readonly TreeFile[], extraFolders: readonly string[]): FolderNode {
    const root: FolderNode = { name: '', path: '', folders: [], files: [] };
    const folderAt = (path: string): FolderNode => {
        let node = root;
        for (const [index, name] of path.split('/').entries()) {
            const at = path
                .split('/')
                .slice(0, index + 1)
                .join('/');
            let next = node.folders.find((folder) => folder.path === at);
            if (next === undefined) {
                next = { name, path: at, folders: [], files: [] };
                node.folders.push(next);
            }
            node = next;
        }
        return node;
    };
    for (const folder of extraFolders) if (folder !== '') folderAt(folder);
    for (const file of files) {
        const slash = file.path.lastIndexOf('/');
        (slash < 0 ? root : folderAt(file.path.slice(0, slash))).files.push(file);
    }
    const sort = (node: FolderNode): void => {
        node.folders.sort((a, b) => a.name.localeCompare(b.name));
        node.files.sort((a, b) =>
            a.path === 'SKILL.md' ? -1 : b.path === 'SKILL.md' ? 1 : a.path.localeCompare(b.path),
        );
        node.folders.forEach(sort);
    };
    sort(root);
    return root;
}

/** Every folder of the skill, `''` (its own folder) first. */
export function foldersOf(files: readonly TreeFile[], extraFolders: readonly string[]): string[] {
    const all = new Set<string>(['']);
    for (const folder of extraFolders) all.add(folder);
    for (const { path } of files) {
        const parts = path.split('/');
        for (let end = 1; end < parts.length; end += 1) all.add(parts.slice(0, end).join('/'));
    }
    return [...all].sort((a, b) => a.localeCompare(b));
}

/** The MIME type a dragged file's path travels under. */
const DRAG_TYPE = 'application/x-landed-skill-file';

export interface SkillFileTreeProps {
    /** The skill folder's name, the tree's root. */
    readonly rootName: string;
    readonly files: readonly TreeFile[];
    /** Folders without files yet. */
    readonly extraFolders?: readonly string[];
    readonly selected: TreeSelection | null;
    readonly onSelect: (selection: TreeSelection) => void;
    /** Moves a file into a folder by dragging it there; the tree is read-only without it. */
    readonly onMove?: (path: string, folder: string) => void;
}

/**
 * A skill folder's files as a tree: collapsible folders, then files with their size, an
 * executable file marked as such. A file or folder is selected with a click or Enter; with
 * `onMove`, a file is dragged onto a folder to move it (the editor also offers "Move to
 * folder…", so dragging is never the only way).
 */
export function SkillFileTree({
    rootName,
    files,
    extraFolders = [],
    selected,
    onSelect,
    onMove,
}: SkillFileTreeProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const root = treeOf(files, extraFolders);
    const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
    const [dropTarget, setDropTarget] = useState<string | null>(null);

    const toggle = (path: string) =>
        setClosed((current) => {
            const next = new Set(current);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
        });

    const dropProps = (folder: string) =>
        onMove === undefined
            ? {}
            : {
                  onDragOver: (event: DragEvent) => {
                      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      setDropTarget(folder);
                  },
                  onDragLeave: () =>
                      setDropTarget((current) => (current === folder ? null : current)),
                  onDrop: (event: DragEvent) => {
                      const path = event.dataTransfer.getData(DRAG_TYPE);
                      setDropTarget(null);
                      if (path) {
                          event.preventDefault();
                          event.stopPropagation();
                          onMove(path, folder);
                      }
                  },
              };

    const rowClass = (active: boolean, drop: boolean) =>
        `flex w-full min-w-0 items-center gap-1.5 rounded-[6px] px-1.5 py-1 text-start font-mono text-mono-sm hover:bg-muted-bg focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent ${
            active ? 'bg-info-bg text-info-text' : ''
        } ${drop ? 'ring-2 ring-info-text' : ''}`;

    const renderFolder = (node: FolderNode, depth: number) => {
        const open = !closed.has(node.path);
        const isRoot = node.path === '';
        const active = selected?.kind === 'folder' && selected.path === node.path;
        return (
            <li key={`folder:${node.path}`} {...dropProps(node.path)}>
                <div
                    className="flex items-center"
                    style={{ paddingInlineStart: `${depth * 0.9}rem` }}
                >
                    {!isRoot && (
                        <button
                            type="button"
                            aria-expanded={open}
                            aria-label={
                                open
                                    ? t('tree.collapse', { folder: node.path })
                                    : t('tree.expand', { folder: node.path })
                            }
                            onClick={() => toggle(node.path)}
                            className="flex size-6 flex-none items-center justify-center rounded-[4px] text-muted-foreground hover:bg-muted-bg focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                        >
                            {open ? (
                                <ChevronDown aria-hidden="true" className="size-3.5" />
                            ) : (
                                <ChevronRight aria-hidden="true" className="size-3.5" />
                            )}
                        </button>
                    )}
                    <button
                        type="button"
                        aria-current={active ? 'true' : undefined}
                        onClick={() => onSelect({ kind: 'folder', path: node.path })}
                        className={rowClass(active, dropTarget === node.path)}
                    >
                        <Folder aria-hidden="true" className="size-4 flex-none text-warn-text" />
                        <span className="min-w-0 truncate">
                            {isRoot ? `${rootName || '…'}/` : `${node.name}/`}
                        </span>
                        <span className="sr-only">{t('tree.folder')}</span>
                    </button>
                </div>
                {open && (node.folders.length > 0 || node.files.length > 0) && (
                    <ul>
                        {node.folders.map((folder) => renderFolder(folder, depth + 1))}
                        {node.files.map((file) => renderFile(file, depth + 1))}
                    </ul>
                )}
            </li>
        );
    };

    const renderFile = (file: TreeFile, depth: number) => {
        const name = file.path.slice(file.path.lastIndexOf('/') + 1);
        const active = selected?.kind === 'file' && selected.path === file.path;
        const Icon = file.executable
            ? SquareTerminal
            : file.binary && imageTypeOf(file.path)
              ? FileImage
              : File;
        const draggable = onMove !== undefined && file.path !== 'SKILL.md';
        return (
            <li key={`file:${file.path}`}>
                <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    draggable={draggable}
                    onDragStart={
                        draggable
                            ? (event) => {
                                  event.dataTransfer.setData(DRAG_TYPE, file.path);
                                  event.dataTransfer.effectAllowed = 'move';
                              }
                            : undefined
                    }
                    onClick={() => onSelect({ kind: 'file', path: file.path })}
                    className={rowClass(active, false)}
                    style={{ paddingInlineStart: `${depth * 0.9 + 1.875}rem` }}
                >
                    <Icon
                        aria-hidden="true"
                        className="size-4 flex-none text-muted-foreground"
                        strokeWidth={1.8}
                    />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    {file.executable && (
                        <span className="rounded-[4px] bg-muted-bg px-1 text-caption text-text-2">
                            {t('tree.exec')}
                        </span>
                    )}
                    <span className="flex-none text-caption text-muted-foreground">
                        {t('file.size', { size: sizeInKb(file.size) })}
                    </span>
                    {file.binary && <span className="sr-only">{t('tree.binary')}</span>}
                </button>
            </li>
        );
    };

    return (
        <ul
            aria-label={t('tree.label', { folder: `${rootName}/` })}
            className="flex flex-col gap-0.5"
        >
            {renderFolder(root, 0)}
        </ul>
    );
}
