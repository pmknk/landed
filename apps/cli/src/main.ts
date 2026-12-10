// The `landed` command. This file only reads argv and picks the command; each command lives
// in its own folder.
import cliPackage from '../package.json';
import { runMcpTools } from './mcp-tools/run-mcp-tools';
import { runSecret } from './secrets/run-secret';
import { runWorker, type Tool } from './worker/run-worker';

const TOOL: Tool = { name: 'landed', version: cliPackage.version };

const USAGE = `Usage: landed <command> [options]

Commands:
  worker      connect this machine to a Landed workspace as its worker and run its jobs
  secret      set, list or unset the secrets HTTP blocks read on this worker
  --version   print the version
  --help      show this help

Run \`landed <command> --help\` for a command's options.
`;

/** The exit code of a command that could not run at all. */
const COULD_NOT_RUN = 1;
/** The exit code of a call the CLI does not understand. */
const USAGE_ERROR = 2;

async function main(argv: readonly string[]): Promise<number> {
    const [command, ...rest] = argv;
    switch (command) {
        case 'worker':
            return runWorker(rest, process.env, TOOL);
        case 'secret':
            return runSecret(rest);
        case 'mcp-tools':
            // Started by `claude` for an agent job; not listed in the usage.
            return runMcpTools(rest, process.env, TOOL.version);
        case '--version':
        case '-v':
            process.stdout.write(`${TOOL.version}\n`);
            return 0;
        case undefined:
        case '--help':
        case '-h':
        case 'help':
            process.stdout.write(USAGE);
            return 0;
        default:
            process.stderr.write(`✗ Unknown command: ${command}\n\n${USAGE}`);
            return USAGE_ERROR;
    }
}

main(process.argv.slice(2)).then(
    (code) => {
        process.exitCode = code;
    },
    (error: unknown) => {
        process.stderr.write(
            `✗ ${TOOL.name}: ${error instanceof Error ? error.message : String(error)}\n`,
        );
        process.exitCode = COULD_NOT_RUN;
    },
);
