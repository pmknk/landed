import { SKILL_FILE_NAME, type SkillFile } from '@landed/contracts';
import {
    Button,
    CodeView,
    Field,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@landed/design-system';
import { TranslatedMarkdownEditor, useApiClient } from '@landed/web-shell';
import { FilePlus, FolderPlus, FolderUp, Replace, Trash2, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import {
    extensionOf,
    pathInFolder,
    readPickedFiles,
    skillFileOfPicked,
    skillFileSize,
    textBytes,
} from '../../../shared/lib/skill-files';
import { freeName } from '../../../shared/lib/slug';
import { BinaryFileView, CODE_EXTENSIONS } from '../../../shared/ui/SkillFilePreview';
import {
    foldersOf,
    SkillFileTree,
    type TreeFile,
    type TreeSelection,
} from '../../../shared/ui/SkillFileTree';
import { CODE_TEXTAREA, NATIVE_CHOICE } from '../../../shared/ui/text-styles';

export interface SkillFilesFieldProps {
    readonly workspaceId: string;
    readonly folderName: string;
    /** SKILL.md's body, for its size. */
    readonly body: string;
    readonly files: readonly SkillFile[];
    readonly onChange: (files: SkillFile[]) => void;
    readonly readOnly: boolean;
    readonly error?: string;
}

/** `folder/name`, or `name` in the skill's own folder. */
const join = (folder: string, name: string): string => (folder === '' ? name : `${folder}/${name}`);

/** The folder a path is in; `''` for the skill's own folder. */
const folderOfPath = (path: string): string =>
    path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';

/** A path's last part. */
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The Select's value for the skill's own folder, which has no path. */
const ROOT_VALUE = '/';

/**
 * The skill folder's files as a tree beside the selected file. "New file", "New folder",
 * "Upload files" and "Upload folder" add to the selected folder (or the selected file's).
 * A selected file is renamed or moved by its path, "Move to folder…" or by dragging it onto a
 * folder; it can be marked executable and deleted. Markdown is edited in the Write / Preview
 * field; code in a plain field with a highlighted preview; a binary file is downloaded,
 * replaced, and previewed when it is an image. A folder is deleted with its files.
 */
export function SkillFilesField({
    workspaceId,
    folderName,
    body,
    files,
    onChange,
    readOnly,
    error,
}: SkillFilesFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const api = useApiClient();
    const errorId = useId();
    const moveId = useId();
    const uploadRef = useRef<HTMLInputElement>(null);
    const folderUploadRef = useRef<HTMLInputElement>(null);
    const replaceRef = useRef<HTMLInputElement>(null);
    const [selected, setSelected] = useState<TreeSelection | null>({
        kind: 'file',
        path: SKILL_FILE_NAME,
    });
    const [extraFolders, setExtraFolders] = useState<string[]>([]);
    const [uploading, setUploading] = useState(false);
    const [uploadNote, setUploadNote] = useState<string | null>(null);

    const treeFiles: TreeFile[] = [
        { path: SKILL_FILE_NAME, size: textBytes(body), binary: false, executable: false },
        ...files.map((one) => ({
            path: one.path,
            size: skillFileSize(one),
            binary: one.blob !== null,
            executable: one.executable,
        })),
    ];
    const folders = foldersOf(treeFiles, extraFolders);
    const target =
        selected === null
            ? ''
            : selected.kind === 'folder'
              ? selected.path
              : folderOfPath(selected.path);
    const index =
        selected?.kind === 'file' ? files.findIndex(({ path }) => path === selected.path) : -1;
    const file = index >= 0 ? files[index] : undefined;

    function setFile(next: SkillFile): void {
        onChange(files.map((one, at) => (at === index ? next : one)));
        if (next.path !== file?.path) setSelected({ kind: 'file', path: next.path });
    }

    function move(path: string, folder: string): void {
        const at = files.findIndex((one) => one.path === path);
        if (at < 0) return;
        const taken = new Set(files.map((one) => one.path));
        let next = join(folder, nameOf(path));
        if (next !== path && taken.has(next)) {
            const dot = next.lastIndexOf('.');
            const stem = dot > next.lastIndexOf('/') + 1 ? next.slice(0, dot) : next;
            const extension = next.slice(stem.length);
            const stems = new Set(
                [...taken].map((one) => one.slice(0, one.length - extension.length)),
            );
            next = `${freeName(stem, stems)}${extension}`;
        }
        onChange(files.map((one, i) => (i === at ? { ...one, path: next } : one)));
        if (selected?.kind === 'file' && selected.path === path) {
            setSelected({ kind: 'file', path: next });
        }
    }

    function addFile(): void {
        const taken = new Set(files.map(({ path }) => path.replace(/\.md$/, '')));
        const base = t('skill.newFile').replace(/\.md$/, '');
        const path = `${freeName(join(target, base), taken)}.md`;
        onChange([...files, { path, content: '', executable: false, blob: null }]);
        setSelected({ kind: 'file', path });
    }

    function addFolder(): void {
        const path = freeName(join(target, t('tree.newFolder')), new Set(folders));
        setExtraFolders((current) => [...current, path]);
        setSelected({ kind: 'folder', path });
    }

    function removeFolder(folder: string): void {
        onChange(files.filter(({ path }) => !path.startsWith(`${folder}/`)));
        setExtraFolders((current) =>
            current.filter((one) => one !== folder && !one.startsWith(`${folder}/`)),
        );
        setSelected({ kind: 'folder', path: folderOfPath(folder) });
    }

    function removeFile(): void {
        if (file === undefined) return;
        onChange(files.filter((_, at) => at !== index));
        setSelected({ kind: 'folder', path: folderOfPath(file.path) });
    }

    async function upload(picked: FileList | null, keepFolders: boolean): Promise<void> {
        if (!picked || picked.length === 0) return;
        setUploading(true);
        setUploadNote(null);
        try {
            const read = await readPickedFiles(Array.from(picked), (one) =>
                join(target, keepFolders ? pathInFolder(one) : one.name),
            );
            const next = [...files];
            for (const one of read.files) {
                if (one.path === SKILL_FILE_NAME) continue;
                const made = await skillFileOfPicked(api, workspaceId, one);
                const at = next.findIndex(({ path }) => path === made.path);
                if (at >= 0) next[at] = made;
                else next.push(made);
            }
            onChange(next);
            if (read.skipped.length > 0) {
                setUploadNote(
                    t('tree.skipped', {
                        files: read.skipped
                            .map(({ path, reason }) => `${path} (${t(`skip.${reason}`)})`)
                            .join(', '),
                    }),
                );
            }
        } catch {
            setUploadNote(t('tree.uploadFailed'));
        } finally {
            setUploading(false);
            for (const input of [uploadRef.current, folderUploadRef.current]) {
                if (input) input.value = '';
            }
        }
    }

    async function replace(picked: FileList | null): Promise<void> {
        const chosen = picked?.[0];
        if (!chosen || file === undefined) return;
        setUploading(true);
        setUploadNote(null);
        try {
            const read = await readPickedFiles([chosen], () => file.path);
            const one = read.files[0];
            if (one === undefined) {
                setUploadNote(t('tree.tooLarge'));
                return;
            }
            setFile(
                await skillFileOfPicked(api, workspaceId, { ...one, executable: file.executable }),
            );
        } catch {
            setUploadNote(t('tree.uploadFailed'));
        } finally {
            setUploading(false);
            if (replaceRef.current) replaceRef.current.value = '';
        }
    }

    const filesIn = (folder: string) =>
        files.filter(({ path }) => folder === '' || path.startsWith(`${folder}/`)).length;

    return (
        <div className="flex flex-col gap-3">
            {!readOnly && (
                <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={addFile}>
                        <FilePlus aria-hidden="true" className="size-3.5!" />
                        {t('tree.addFile')}
                    </Button>
                    <Button type="button" variant="secondary" size="sm" onClick={addFolder}>
                        <FolderPlus aria-hidden="true" className="size-3.5!" />
                        {t('tree.addFolder')}
                    </Button>
                    <input
                        ref={uploadRef}
                        type="file"
                        multiple
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                        onChange={(event) => void upload(event.target.files, false)}
                    />
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={uploading}
                        loadingLabel={t('tree.uploading')}
                        onClick={() => uploadRef.current?.click()}
                    >
                        <Upload aria-hidden="true" className="size-3.5!" />
                        {t('tree.uploadFiles')}
                    </Button>
                    <input
                        ref={(element) => {
                            folderUploadRef.current = element;
                            // Not in React's input props: lets the person pick a whole folder.
                            if (element) element.webkitdirectory = true;
                        }}
                        type="file"
                        multiple
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                        onChange={(event) => void upload(event.target.files, true)}
                    />
                    <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={uploading}
                        onClick={() => folderUploadRef.current?.click()}
                    >
                        <FolderUp aria-hidden="true" className="size-3.5!" />
                        {t('tree.uploadFolder')}
                    </Button>
                    <span className="text-small text-muted-foreground">
                        {t('tree.addingTo', {
                            folder: `${target === '' ? folderName : join(folderName, target)}/`,
                        })}
                    </span>
                </div>
            )}
            {uploadNote && (
                <p role="status" className="text-small text-warn-text">
                    {uploadNote}
                </p>
            )}
            <div
                className="grid overflow-hidden rounded-box border border-line md:grid-cols-[17rem_minmax(0,1fr)]"
                aria-describedby={error ? errorId : undefined}
            >
                <div className="border-b border-line bg-surface md:border-e md:border-b-0">
                    <div className="max-h-[32rem] overflow-auto p-2">
                        <SkillFileTree
                            rootName={folderName}
                            files={treeFiles}
                            extraFolders={extraFolders}
                            selected={selected}
                            onSelect={setSelected}
                            onMove={readOnly ? undefined : move}
                        />
                    </div>
                </div>
                <div className="flex min-w-0 flex-col gap-3 p-4">
                    {selected?.kind === 'file' && selected.path === SKILL_FILE_NAME && (
                        <p className="text-small text-muted-foreground">
                            {t('file.instructionsAbove')}
                        </p>
                    )}
                    {selected?.kind === 'folder' && (
                        <div className="flex flex-col gap-3">
                            <p className="font-mono text-mono-sm">
                                {`${join(folderName, selected.path)}/`}
                            </p>
                            <p className="text-small text-muted-foreground">
                                {t('tree.folderText', { count: filesIn(selected.path) })}
                            </p>
                            {!readOnly && selected.path !== '' && (
                                <div>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => removeFolder(selected.path)}
                                    >
                                        <Trash2 aria-hidden="true" className="size-3.5!" />
                                        {t('tree.deleteFolder')}
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                    {file !== undefined && (
                        <>
                            <Field label={t('skill.path')} description={t('skill.pathHint')}>
                                <Input
                                    value={file.path}
                                    readOnly={readOnly}
                                    autoComplete="off"
                                    spellCheck={false}
                                    className="font-mono"
                                    onChange={(event) =>
                                        setFile({ ...file, path: event.target.value })
                                    }
                                />
                            </Field>
                            {!readOnly && (
                                <div className="flex flex-wrap items-end gap-3">
                                    <div className="flex min-w-48 flex-col gap-1.5">
                                        <span id={moveId} className="text-label">
                                            {t('tree.moveTo')}
                                        </span>
                                        <Select
                                            value={folderOfPath(file.path) || ROOT_VALUE}
                                            onValueChange={(folder) =>
                                                move(file.path, folder === ROOT_VALUE ? '' : folder)
                                            }
                                        >
                                            <SelectTrigger aria-labelledby={moveId}>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {folders.map((folder) => (
                                                    <SelectItem
                                                        key={folder || ROOT_VALUE}
                                                        value={folder || ROOT_VALUE}
                                                    >
                                                        {`${join(folderName, folder)}/`}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <label className="flex h-9 cursor-pointer items-center gap-2">
                                        <input
                                            type="checkbox"
                                            checked={file.executable}
                                            onChange={(event) =>
                                                setFile({
                                                    ...file,
                                                    executable: event.target.checked,
                                                })
                                            }
                                            className={NATIVE_CHOICE}
                                        />
                                        {t('tree.executable')}
                                    </label>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        className="ms-auto"
                                        onClick={removeFile}
                                    >
                                        <Trash2 aria-hidden="true" className="size-3.5!" />
                                        {t('tree.deleteFile')}
                                    </Button>
                                </div>
                            )}
                            {readOnly && file.executable && (
                                <p className="text-small text-muted-foreground">
                                    {t('tree.isExecutable')}
                                </p>
                            )}
                            {file.blob !== null ? (
                                <div className="flex flex-col gap-3">
                                    <BinaryFileView
                                        workspaceId={workspaceId}
                                        path={file.path}
                                        size={file.blob.size}
                                        source={file.blob}
                                    />
                                    {!readOnly && (
                                        <div>
                                            <input
                                                ref={replaceRef}
                                                type="file"
                                                className="sr-only"
                                                tabIndex={-1}
                                                aria-hidden="true"
                                                onChange={(event) =>
                                                    void replace(event.target.files)
                                                }
                                            />
                                            <Button
                                                type="button"
                                                variant="secondary"
                                                size="sm"
                                                loading={uploading}
                                                loadingLabel={t('tree.uploading')}
                                                onClick={() => replaceRef.current?.click()}
                                            >
                                                <Replace aria-hidden="true" className="size-3.5!" />
                                                {t('tree.replace')}
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <FileContent
                                    file={file}
                                    readOnly={readOnly}
                                    label={t('skill.content', { path: file.path })}
                                    onChange={(content) => setFile({ ...file, content })}
                                />
                            )}
                        </>
                    )}
                </div>
            </div>
            {error && (
                <p id={errorId} role="alert" className="text-small text-err-text">
                    {error}
                </p>
            )}
        </div>
    );
}

/**
 * One text file's contents: Markdown (`.md`) in the Write / Preview / Split field; code in a
 * plain mono field with its highlighted preview below (only the preview when read-only);
 * anything else as plain mono text.
 */
function FileContent({
    file,
    readOnly,
    label,
    onChange,
}: {
    readonly file: SkillFile;
    readonly readOnly: boolean;
    readonly label: string;
    readonly onChange: (content: string) => void;
}) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const extension = extensionOf(file.path);
    if (extension === 'md') {
        return (
            <Field label={label}>
                <TranslatedMarkdownEditor
                    kind="skill-file"
                    fieldLabel={label}
                    rows={12}
                    value={file.content}
                    readOnly={readOnly}
                    onValueChange={onChange}
                />
            </Field>
        );
    }
    const code = CODE_EXTENSIONS.has(extension);
    return (
        <div className="flex flex-col gap-3">
            {!(readOnly && code) && (
                <Field label={label}>
                    <textarea
                        rows={12}
                        value={file.content}
                        readOnly={readOnly}
                        spellCheck={false}
                        className={CODE_TEXTAREA}
                        onChange={(event) => onChange(event.target.value)}
                    />
                </Field>
            )}
            {code && file.content !== '' && (
                <section
                    aria-label={t('tree.highlighted', { path: file.path })}
                    className="flex flex-col gap-1.5"
                >
                    <span aria-hidden="true" className="text-label">
                        {t('tree.highlightedLabel')}
                    </span>
                    <CodeView code={file.content} language={extension} className="max-h-[24rem]" />
                </section>
            )}
        </div>
    );
}
