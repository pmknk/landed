import type { AgentJobTests } from '@landed/contracts';
import { z } from 'zod';
import type { JobContext } from '../job-context';

// A test environment names the worker secrets it needs to sign in (`secrets: [ADMIN_PASSWORD]`),
// never their values. A step that runs or writes tests gets those secrets as environment
// variables of the same names: the run's environment's, or every environment's when the block
// asks a person which (or writes tests). Values are never logged: the log says which names.

const Environments = z.object({
    environments: z.array(z.object({ name: z.string(), secrets: z.array(z.string()) })),
});

/** The worker secrets the job's test environments name, as environment variables. */
export async function testSecretsEnv(
    context: Pick<JobContext, 'api' | 'secrets'>,
    jobId: string,
    tests: AgentJobTests | null,
    signal: AbortSignal,
    log: (line: string) => void,
): Promise<Record<string, string>> {
    if (tests === null || tests.access === 'none' || tests.access === 'read') return {};
    let listed: z.infer<typeof Environments>;
    try {
        const answer = await context.api.testTool(jobId, 'list_environments', {}, signal);
        if (answer.isError) return {};
        listed = Environments.parse(JSON.parse(answer.text));
    } catch {
        return {};
    }
    const wanted = tests.run?.environment ?? null;
    const environments = listed.environments.filter(
        ({ name }) => wanted === null || name.toLowerCase() === wanted.toLowerCase(),
    );
    const env: Record<string, string> = {};
    for (const environment of environments) {
        for (const name of environment.secrets) {
            if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
            const value = context.secrets[name];
            if (value === undefined) {
                log(`! The secret ${name} of ${environment.name} is not set on this worker`);
                continue;
            }
            env[name] = value;
        }
    }
    const names = Object.keys(env);
    if (names.length > 0) log(`Test environment secrets: ${names.join(', ')} (names only)`);
    return env;
}
