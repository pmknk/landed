/**
 * Stores the bytes of the binary files of a workspace's skills, by their SHA-256 in hex. The
 * same bytes are stored once per workspace; versions and copies of a skill share them.
 */
export interface SkillBlobStore {
    /** Stores the bytes under their SHA-256; storing them again does nothing. */
    put(workspaceId: string, sha256: string, bytes: Uint8Array, at: Date): Promise<void>;

    /** The bytes; null when the workspace has none under this SHA-256. */
    get(workspaceId: string, sha256: string): Promise<Uint8Array | null>;

    /** Which of these SHA-256s the workspace has bytes for. */
    existing(workspaceId: string, shas: readonly string[]): Promise<Set<string>>;
}
