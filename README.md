# Landed

Landed runs tickets through pipelines of AI agents and built-in blocks: an agent writes the
spec, another implements it, checks and CI run, a person reviews where you ask for it, and the
branch is pushed with a pull request. Your code never leaves your machines: Landed reaches it
through **workers**, machines you connect that run Claude Code next to your repositories.

What is in the box:

- **Pipelines** on a map: agent, person, condition, wait (timer, CI, webhook, sub-tickets),
  script, HTTP and MCP blocks, flows, Push & PR, loops with limits.
- **Agents** with instructions, skills, memory, model and limits, file/internet/command access
  (a list of commands, or "All commands"), MCP servers, sub-tickets and ticket updates.
- **Tickets** with a live **Run** tab (what each agent writes, its tools, inputs, prompt and
  outputs), restart a step or run again from one, sub-tickets that run in parallel and merge.
- **Inbox** for questions, stuck tickets and approvals; **Chats** with agents; **Ask AI**, which
  reads the workspace and run logs and proposes changes you apply (with undo).
- **Library**: agents, skills, instructions, memory, blocks, flows, MCP servers (with templates
  for Jira, Linear, GitHub and more), and **Pages**; **Usage** with API-equivalent cost.

## Apps

| App        | What it is                                                           |
| ---------- | -------------------------------------------------------------------- |
| `apps/api` | NestJS API and the run engine (Postgres)                             |
| `apps/web` | React + Vite web app; in development `/api` is proxied to the API    |
| `apps/cli` | The `landed` command: `landed worker` connects a machine as a worker |

`apps/worker` is a placeholder for server-side background work; Landed does not need it.

## Requirements

On the machine that runs the API and the web app:

- Node 26 (see `.nvmrc`) and npm
- Docker, for the development Postgres (or your own Postgres 17)

On each worker machine:

- Node 26 and a checkout of this repository
- [Claude Code](https://docs.claude.com/en/docs/claude-code) as `claude` on `PATH`, signed in
  with your Claude login or with `ANTHROPIC_API_KEY` set
- `git`, and the repositories your projects use cloned on it
- `gh` signed in, or a token, if pipelines use Push & PR or wait on GitHub Actions
- whatever your MCP servers need (`uvx`, `npx`, `docker`…)

## First run

```sh
npm install
cp .env.example .env        # works as is for local development
npm run db:up               # Postgres in Docker on 127.0.0.1:5432
npm run db:migrate          # create and update the database tables
```

Then start the API and the web app, each in its own terminal:

```sh
npm run dev:api             # API on http://localhost:3000 (LANDED_API_PORT)
npm run dev:web             # web app on http://localhost:4200 (LANDED_WEB_PORT)
```

Open http://localhost:4200, create an account and a workspace, then a project.

### Connect a worker

In the web app, **Workers → Add worker** creates a token (`landed_wk_…`, shown once). On the
machine with your repositories:

```sh
npm run landed -- worker --token landed_wk_… --host http://localhost:4200
```

Or with the environment, which is handy on servers and in CI:

```sh
LANDED_HOST=https://landed.example.com LANDED_TOKEN=landed_wk_… npm run landed -- worker
```

| Option                 | What it does                                                                  |
| ---------------------- | ----------------------------------------------------------------------------- |
| `--token`              | the worker token (`LANDED_TOKEN`)                                             |
| `--host`               | the Landed web app (`LANDED_HOST`, default `http://localhost:4200`)           |
| `--api`                | the API URL when it is not `<host>/api` (`LANDED_API`)                        |
| `--allow-terminal`     | lets the worker's owner and the workspace's Owner/Admins open terminals on it |
| `--pages-dir <folder>` | a folder of pages Landed may show; repeat it for more folders                 |

A worker process runs one job at a time. To run steps or sub-tickets in parallel, start more
processes with the same token on the same machine (sub-tickets merge on the parent's machine).

Then add your repositories under **Repositories** (pick each one's folder on the worker) and
attach them to the project.

### Secrets on the worker

Secrets stay on the worker; Landed only knows their names. Blocks and MCP servers refer to them
by name.

```sh
npm run landed -- secret set JIRA_API_TOKEN     # asks for the value without showing it
npm run landed -- secret list
npm run landed -- secret unset JIRA_API_TOKEN
```

## Updating

After pulling new code, every time:

```sh
git pull
npm install
npm run db:migrate          # the API does not migrate on start
```

Then restart the API, the web app **and every worker**: much of Landed lives in the worker (the
run log, cost, MCP servers, sub-tickets), and an old worker runs without it.

A ticket keeps its pipeline map as it was when its run started; agents are read from the
library at every step unless the ticket pins agent versions.

## Configuration

Set in `.env` (see `.env.example`):

| Variable                  | What it is                                                                     |
| ------------------------- | ------------------------------------------------------------------------------ |
| `LANDED_POSTGRES_PORT`    | the development Postgres port (5432)                                           |
| `LANDED_API_PORT`         | the API port (3000; `PORT` wins when set)                                      |
| `LANDED_WEB_PORT`         | the web app port (4200)                                                        |
| `LANDED_DATABASE_URL`     | the Postgres connection URL                                                    |
| `LANDED_PUBLIC_URL`       | the web app's public URL; changes must come from this origin                   |
| `LANDED_SIGNUP`           | `off` turns off "Create an account"                                            |
| `LANDED_TRUSTED_PROXIES`  | reverse proxies whose `X-Forwarded-For` is trusted                             |
| `LANDED_PAGE_FRAME_KEY`   | the key that signs page addresses; set it in production to a long random value |
| `LANDED_KEEP_TICKET_DAYS` | days a finished ticket's folder is kept on workers (0: never removed)          |

On a worker: `LANDED_HOME` (default `~/.landed`) and `LANDED_DEBUG` for debug lines.

## Where work happens on a worker

Each ticket gets its own folder with a git worktree of every repository a step used, on the
ticket's branch `landed/<KEY>-<n>`, made from a freshly fetched main the first time it is
needed:

```text
~/.landed/                 # or LANDED_HOME
└── tickets/
    ├── WEB-12/
    │   ├── api/           # worktree of the repository keyed "api", branch landed/WEB-12
    │   ├── web/
    │   └── _work/         # where a step without repositories runs
    └── test-<id>/         # test runs, removed afterwards
```

Your own folders are never checked out or changed. Push & PR pushes only `landed/…` branches,
never forced. An agent with "All commands" can run anything as the worker's user, pushing
included, so give it only to agents you trust on machines you trust.

## Troubleshooting

- **The API fails at start, or pages break after an update**: run `npm run db:migrate`.
- **A ticket waits for a worker**: a worker with the step's repositories (and, for MCP servers
  from workers, those servers) must be online.
- **"Permission to use Bash … has been denied"** in a run: the agent may not run that command.
  Add it under the agent's Access → Commands, or use a built-in block (Push & PR for pushing).
- **An agent can't reach an MCP server**: open it in Library → MCP servers and run Test
  connection on that worker; check the worker secrets it names.
- **A step seems stuck**: the Run tab shows "No activity for N min"; use Restart step.

## Check

```sh
npm run build        # build every project
npm run lint         # ESLint
npm run typecheck    # tsc --noEmit
npm run format       # Prettier
```

`CLAUDE.md` has detailed notes on how each part works.
