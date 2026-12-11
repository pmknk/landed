import { SKILL_FILE_NAME, type SkillFile } from '@landed/contracts';
import { Button, CodeView, Field, Input } from '@landed/design-system';
import { TranslatedMarkdownEditor } from '@landed/web-shell';
import { Plus, Upload, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SkillFileIcon, skillFileKind } from '../../../entities/skill';
import { LIBRARY_NAMESPACE } from '../../../shared/i18n/library-messages';
import { freeName } from '../../../shared/lib/slug';
import { kilobytes, readTextFiles } from '../../../shared/lib/text-files';
import { CODE_TEXTAREA } from '../../../shared/ui/text-styles';

export interface SkillFilesFieldProps {
    readonly folderName: string;
    /** SKILL.md's body, for its size. */
    readonly body: string;
    readonly files: readonly SkillFile[];
    readonly onChange: (files: SkillFile[]) => void;
    readonly readOnly: boolean;
    readonly error?: string;
}

/**
 * The skill folder's files: SKILL.md ("Instructions above"), then each extra file with its
 * kind and size, opened to edit its path and contents, and removed with ×. "Add file" adds an
 * empty one, opened; "Upload" adds text files from the computer, replacing a file at the same
 * path.
 */
export function SkillFilesField({
    folderName,
    body,
    files,
    onChange,
    readOnly,
    error,
}: SkillFilesFieldProps) {
    const { t } = useTranslation(LIBRARY_NAMESPACE);
    const listId = useId();
    const errorId = useId();
    const uploadRef = useRef<HTMLInputElement>(null);
    const addRef = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState<number | null>(null);

    function setFile(index: number, file: SkillFile): void {
        onChange(files.map((one, at) => (at === index ? file : one)));
    }

    function add(): void {
        const taken = new Set(files.map(({ path }) => path.replace(/\.md$/, '')));
        const path = `${freeName(t('skill.newFile').replace(/\.md$/, ''), taken)}.md`;
        onChange([...files, { path, content: '' }]);
        setOpen(files.length);
    }

    function remove(index: number): void {
        onChange(files.filter((_, at) => at !== index));
        setOpen(null);
        requestAnimationFrame(() => addRef.current?.focus());
    }

    async function upload(picked: FileList | null): Promise<void> {
        if (!picked) return;
        const { files: read } = await readTextFiles(Array.from(picked), (file) => file.name);
        const next = [...files];
        for (const file of read) {
            if (file.path === SKILL_FILE_NAME) continue;
            const at = next.findIndex(({ path }) => path === file.path);
            if (at >= 0) next[at] = file;
            else next.push(file);
        }
        onChange(next);
        if (uploadRef.current) uploadRef.current.value = '';
    }

    return (
        <div className="flex flex-col gap-3">
            <div
                className="overflow-hidden rounded-box border border-line"
                aria-describedby={error ? errorId : undefined}
            >
                <div
                    id={listId}
                    className="border-b border-line bg-surface px-4 py-2 text-small text-muted-foreground"
                >
                    <span className="sr-only">
                        {t('skill.filesLabel', { folder: `${folderName}/` })}
                    </span>
                    <span aria-hidden="true" className="font-mono">
                        {folderName || '…'}/
                    </span>
                </div>
                <ul aria-labelledby={listId}>
                    <li className="flex items-center gap-3 px-4 py-2">
                        <SkillFileIcon path={SKILL_FILE_NAME} />
                        <span className="min-w-0 flex-1 font-mono text-mono-sm">
                            {SKILL_FILE_NAME}
                        </span>
                        <span className="w-32 text-small text-muted-foreground">
                            {t('file.instructionsAbove')}
                        </span>
                        <span className="w-16 text-end text-small text-muted-foreground">
                            {t('file.size', { size: kilobytes(body) })}
                        </span>
                        {!readOnly && <span aria-hidden="true" className="size-8" />}
                    </li>
                    {files.map((file, index) => (
                        <li key={index} className="border-t border-line">
                            <div className="flex items-center gap-3 px-4 py-1.5">
                                <SkillFileIcon path={file.path} />
                                <button
                                    type="button"
                                    aria-expanded={open === index}
                                    aria-label={t('skill.edit', { path: file.path })}
                                    onClick={() => setOpen(open === index ? null : index)}
                                    className="min-w-0 flex-1 rounded-[4px] text-start font-mono text-mono-sm [overflow-wrap:anywhere] hover:underline focus-visible:shadow-focus focus-visible:outline-2 focus-visible:outline-transparent"
                                >
                                    {file.path}
                                </button>
                                <span className="w-32 text-small text-muted-foreground">
                                    {t(`file.${skillFileKind(file.path)}`)}
                                </span>
                                <span className="w-16 text-end text-small text-muted-foreground">
                                    {t('file.size', { size: kilobytes(file.content) })}
                                </span>
                                {!readOnly && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        aria-label={t('remove', { name: file.path })}
                                        className="size-8 p-0 text-muted-foreground"
                                        onClick={() => remove(index)}
                                    >
                                        <X aria-hidden="true" />
                                    </Button>
                                )}
                            </div>
                            {open === index && (
                                <div className="flex flex-col gap-3 border-t border-line bg-surface px-4 py-3">
                                    <Field
                                        label={t('skill.path')}
                                        description={t('skill.pathHint')}
                                    >
                                        <Input
                                            value={file.path}
                                            readOnly={readOnly}
                                            autoComplete="off"
                                            spellCheck={false}
                                            className="font-mono"
                                            onChange={(event) =>
                                                setFile(index, {
                                                    ...file,
                                                    path: event.target.value,
                                                })
                                            }
                                        />
                                    </Field>
                                    <FileContent
                                        file={file}
                                        readOnly={readOnly}
                                        label={t('skill.content', { path: file.path })}
                                        onChange={(content) => setFile(index, { ...file, content })}
                                    />
                                    <div>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            onClick={() => setOpen(null)}
                                        >
                                            {t('skill.doneEditing')}
                                        </Button>
                                    </div>
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            </div>
            {error && (
                <p id={errorId} role="alert" className="text-small text-err-text">
                    {error}
                </p>
            )}
            {!readOnly && (
                <div className="flex flex-wrap gap-2">
                    <Button ref={addRef} type="button" variant="secondary" onClick={add}>
                        <Plus aria-hidden="true" className="size-3.5!" />
                        {t('skill.addFile')}
                    </Button>
                    <input
                        ref={uploadRef}
                        type="file"
                        multiple
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                        onChange={(event) => void upload(event.target.files)}
                    />
                    <Button
                        type="button"
                        variant="secondary"
                        aria-label={t('skill.uploadLabel')}
                        onClick={() => uploadRef.current?.click()}
                    >
                        <Upload aria-hidden="true" className="size-3.5!" />
                        {t('skill.upload')}
                    </Button>
                </div>
            )}
        </div>
    );
}

/** The extensions shown as highlighted code when read-only. */
const CODE_EXTENSIONS = new Set(['sh', 'bash', 'py', 'js', 'mjs', 'ts', 'json', 'yaml', 'yml']);

/** A file's extension, lower case; '' without one. */
const extensionOf = (path: string): string =>
    /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';

/**
 * One file's contents: Markdown (`.md`) in the Write / Preview / Split field; code read-only as
 * highlighted code; anything else, and code being edited, as plain mono text.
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
    const extension = extensionOf(file.path);
    if (extension === 'md') {
        return (
            <Field label={label}>
                <TranslatedMarkdownEditor
                    kind="skill-file"
                    fieldLabel={label}
                    rows={10}
                    value={file.content}
                    readOnly={readOnly}
                    onValueChange={onChange}
                />
            </Field>
        );
    }
    if (readOnly && CODE_EXTENSIONS.has(extension)) {
        return (
            <section aria-label={label} className="flex flex-col gap-1.5">
                <span className="text-label">{label}</span>
                <CodeView code={file.content} language={extension} className="max-h-[32rem]" />
            </section>
        );
    }
    return (
        <Field label={label}>
            <textarea
                rows={10}
                value={file.content}
                readOnly={readOnly}
                spellCheck={false}
                className={CODE_TEXTAREA}
                onChange={(event) => onChange(event.target.value)}
            />
        </Field>
    );
}
