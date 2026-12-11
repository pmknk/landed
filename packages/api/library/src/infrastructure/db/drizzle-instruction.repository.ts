import { and, asc, eq } from 'drizzle-orm';
import { Instruction } from '../../domain/instruction/instruction.aggregate';
import { ConcurrencyError, InstructionNameTaken } from '../../domain/library.errors';
import type { InstructionRepository } from '../../domain/ports/instruction.repository';
import type { LibraryDatabase } from './database';
import { instructions } from './schema';

type InstructionRow = typeof instructions.$inferSelect;

/** Postgres's `unique_violation`. */
const UNIQUE_VIOLATION = '23505';

function toDomain(row: InstructionRow): Instruction {
    return Instruction.restore({
        id: row.id,
        workspaceId: row.workspaceId,
        settings: { name: row.name, body: row.body },
        version: row.version,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    });
}

/** Whether Postgres refused the write for the workspace's unique names. */
function isNameTaken(error: unknown): boolean {
    const cause = error instanceof Error && 'cause' in error ? error.cause : error;
    return (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === UNIQUE_VIOLATION
    );
}

/** Stores instructions in Postgres, one statement per call; a save checks the stored version. */
export class DrizzleInstructionRepository implements InstructionRepository {
    constructor(private readonly db: LibraryDatabase) {}

    async add(instruction: Instruction): Promise<void> {
        try {
            await this.db.insert(instructions).values({
                ...instruction.settings,
                id: instruction.id,
                workspaceId: instruction.workspaceId,
                version: instruction.version,
                createdAt: instruction.createdAt,
                updatedAt: instruction.updatedAt,
            });
        } catch (error) {
            if (isNameTaken(error)) throw new InstructionNameTaken();
            throw error;
        }
    }

    async save(instruction: Instruction, expectedVersion: number): Promise<void> {
        let saved: { id: string }[];
        try {
            saved = await this.db
                .update(instructions)
                .set({
                    ...instruction.settings,
                    version: instruction.version,
                    updatedAt: instruction.updatedAt,
                })
                .where(
                    and(
                        eq(instructions.id, instruction.id),
                        eq(instructions.version, expectedVersion),
                    ),
                )
                .returning({ id: instructions.id });
        } catch (error) {
            if (isNameTaken(error)) throw new InstructionNameTaken();
            throw error;
        }
        if (saved.length === 0) throw new ConcurrencyError();
    }

    async delete(instruction: Instruction): Promise<void> {
        await this.db.delete(instructions).where(eq(instructions.id, instruction.id));
    }

    async get(workspaceId: string, instructionId: string): Promise<Instruction | null> {
        const [row] = await this.db
            .select()
            .from(instructions)
            .where(
                and(eq(instructions.workspaceId, workspaceId), eq(instructions.id, instructionId)),
            );
        return row === undefined ? null : toDomain(row);
    }

    async listByWorkspace(workspaceId: string): Promise<Instruction[]> {
        const rows = await this.db
            .select()
            .from(instructions)
            .where(eq(instructions.workspaceId, workspaceId))
            .orderBy(asc(instructions.name), asc(instructions.id));
        return rows.map(toDomain);
    }
}
