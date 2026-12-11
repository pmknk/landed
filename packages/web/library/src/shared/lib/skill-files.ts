import {
    MAX_SKILL_BINARY_BYTES,
    MAX_SKILL_TEXT_LENGTH,
    MAX_SKILL_TOTAL_BYTES,
    SKILL_FILE_NAME,
    SkillBlobRef,
    type SkillFile,
} from '@landed/contracts';
import { apiUrl, type ApiClient } from '@landed/web-shell';
import { useEffect, useState } from 'react';

// Files of a skill folder in the browser: read from the computer (text as text, anything else as
// bytes), binary files sent to Landed by their bytes once a skill is saved, and read back to
// preview or download.

/** A file the person picked, at its path inside the chosen folder. */
export interface PickedFile {
    readonly path: string;
    readonly size: number;
    /** Its text; null for a binary file. */
    readonly text: string | null;
    readonly bytes: Uint8Array;
    /** A text file that starts with `#!` is taken as executable. */
    readonly executable: boolean;
}

/** Why a picked file was left out. */
export type PickSkip = 'tooLarge' | 'totalCap';

/** The files that were read, and the ones left out with why. */
export interface PickedFiles {
    readonly files: PickedFile[];
    readonly skipped: { readonly path: string; readonly reason: PickSkip }[];
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** The bytes as text; null for binary content (a NUL byte, or not UTF-8). */
export function textOf(bytes: Uint8Array): string | null {
    if (bytes.includes(0)) return null;
    try {
        return utf8.decode(bytes);
    } catch {
        return null;
    }
}

/** A path starts with a dot segment, e.g. `.DS_Store` or `.git/…`: left out silently. */
const isHidden = (path: string) => path.split('/').some((part) => part.startsWith('.'));

/**
 * Reads each file at `pathOf(file)`: text files up to a skill file's length, binary files up to
 * 5 MB, 20 MB in all. Hidden files are dropped; the rest left out are listed with why.
 * SKILL.md comes first, then the rest by path.
 */
export async function readPickedFiles(
    picked: Iterable<File>,
    pathOf: (file: File) => string,
): Promise<PickedFiles> {
    const files: PickedFile[] = [];
    const skipped: { path: string; reason: PickSkip }[] = [];
    let total = 0;
    for (const file of picked) {
        const path = pathOf(file);
        if (path === '' || isHidden(path)) continue;
        if (file.size > MAX_SKILL_BINARY_BYTES) {
            skipped.push({ path, reason: 'tooLarge' });
            continue;
        }
        if (total + file.size > MAX_SKILL_TOTAL_BYTES) {
            skipped.push({ path, reason: 'totalCap' });
            continue;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const text = textOf(bytes);
        if (text !== null && text.length > MAX_SKILL_TEXT_LENGTH) {
            skipped.push({ path, reason: 'tooLarge' });
            continue;
        }
        total += bytes.length;
        files.push({
            path,
            size: bytes.length,
            text,
            bytes,
            executable: text !== null && text.startsWith('#!'),
        });
    }
    files.sort((a, b) =>
        a.path === SKILL_FILE_NAME
            ? -1
            : b.path === SKILL_FILE_NAME
              ? 1
              : a.path.localeCompare(b.path),
    );
    return { files, skipped };
}

/** The file's path below the folder the person chose: its relative path without its first part. */
export function pathInFolder(file: File): string {
    return file.webkitRelativePath.split('/').slice(1).join('/');
}

/** The name of the folder the person chose, from any of its files. */
export function chosenFolderName(file: File): string {
    return file.webkitRelativePath.split('/')[0] ?? '';
}

const encoder = new TextEncoder();

/** A text's size in bytes, as UTF-8. */
export const textBytes = (text: string): number => encoder.encode(text).length;

/** A size in KB with one decimal, as the file lists show it; never below 0.1. */
export function kilobytes(text: string): string {
    return sizeInKb(textBytes(text));
}

/** A byte count in KB with one decimal; never below 0.1. */
export const sizeInKb = (bytes: number): string => Math.max(0.1, bytes / 1024).toFixed(1);

/** A skill file's size in bytes: its text's, or its binary bytes'. */
export const skillFileSize = (file: SkillFile): number =>
    file.blob ? file.blob.size : textBytes(file.content);

/** Bytes as base64, in chunks so a large file never overflows the call stack. */
export function base64Of(bytes: Uint8Array): string {
    let binary = '';
    const chunk = 0x8000;
    for (let at = 0; at < bytes.length; at += chunk) {
        binary += String.fromCharCode(...bytes.subarray(at, at + chunk));
    }
    return btoa(binary);
}

/** Base64 as bytes. */
export function bytesOf(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
    return bytes;
}

/** `/workspaces/:workspaceId/skills/blobs`. */
const blobsPath = (workspaceId: string): string =>
    `/workspaces/${encodeURIComponent(workspaceId)}/skills/blobs`;

/** Sends a binary file's bytes to Landed: answers what a skill file keeps of it. */
export function uploadSkillBlob(
    api: ApiClient,
    workspaceId: string,
    bytes: Uint8Array,
): Promise<SkillBlobRef> {
    return api.post(blobsPath(workspaceId), { data: base64Of(bytes) }, SkillBlobRef);
}

/** A picked file as a skill file: text as it is, a binary file sent to Landed first. */
export async function skillFileOfPicked(
    api: ApiClient,
    workspaceId: string,
    file: Pick<PickedFile, 'path' | 'text' | 'bytes' | 'executable'>,
): Promise<SkillFile> {
    if (file.text !== null) {
        return { path: file.path, content: file.text, executable: file.executable, blob: null };
    }
    const blob = await uploadSkillBlob(api, workspaceId, file.bytes);
    return { path: file.path, content: '', executable: file.executable, blob };
}

/** A binary file's bytes from Landed. */
export async function fetchSkillBlob(workspaceId: string, sha256: string): Promise<Blob> {
    const response = await fetch(apiUrl(`${blobsPath(workspaceId)}/${sha256}`), {
        credentials: 'same-origin',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.blob();
}

const IMAGE_TYPES: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
};

/** A file's extension, lower case; '' without one. */
export const extensionOf = (path: string): string =>
    /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';

/** An image's media type by its extension; null when it is not an image a page shows. */
export const imageTypeOf = (path: string): string | null => IMAGE_TYPES[extensionOf(path)] ?? null;

/**
 * An object URL for bytes, typed by the file's extension; revoked when the bytes change or the
 * component goes. `source` is the bytes, or a binary file's checksum to read from Landed.
 */
export function useObjectUrl(
    workspaceId: string,
    path: string,
    source: Uint8Array | { readonly sha256: string } | null,
): { readonly url: string | null; readonly failed: boolean } {
    const [state, setState] = useState<{ url: string | null; failed: boolean }>({
        url: null,
        failed: false,
    });
    const key = source === null ? null : 'sha256' in source ? source.sha256 : source;
    useEffect(() => {
        if (source === null) return;
        let url: string | null = null;
        let gone = false;
        const type = imageTypeOf(path) ?? 'application/octet-stream';
        const made =
            'sha256' in source
                ? fetchSkillBlob(workspaceId, source.sha256).then(
                      (blob) => new Blob([blob], { type }),
                  )
                : Promise.resolve(new Blob([new Uint8Array(source)], { type }));
        made.then(
            (blob) => {
                if (gone) return;
                url = URL.createObjectURL(blob);
                setState({ url, failed: false });
            },
            () => {
                if (!gone) setState({ url: null, failed: true });
            },
        );
        return () => {
            gone = true;
            if (url !== null) URL.revokeObjectURL(url);
            setState({ url: null, failed: false });
        };
        // `key` stands for the source: the same bytes or checksum make the same URL.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [workspaceId, path, key]);
    return state;
}

/** Saves bytes as a file on the person's computer, by its name. */
export function downloadUrl(url: string, path: string): void {
    const link = document.createElement('a');
    link.href = url;
    link.download = path.split('/').pop() ?? path;
    document.body.append(link);
    link.click();
    link.remove();
}
