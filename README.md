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
- **Tests**: Landed's own end-to-end tests in plain language, walked by an agent in a real
  browser (Playwright MCP) and never written into your repositories. Test environments are skills
  with `kind: test-environment`; "Write tests" and "Run tests" blocks write drafts and run the
  related tests, and a failure loops back with its evidence. Machine tests live in
  `~/.landed/tests` on a worker.

## Apps

| App            | What it is                                                           |
| -------------- | -------------------------------------------------------------------- |
| `apps/api`     | NestJS API and the run engine (Postgres)                             |
| `apps/web`     | React + Vite web app; in development `/api` is proxied to the API    |
| `apps/cli`     | The `landed` command: `landed worker` connects a machine as a worker |
| `apps/desktop` | Landed Desktop: the whole stack and local workers in one app         |

`apps/worker` is a placeholder for server-side background work; Landed does not need it.

## Landed Desktop

Landed Desktop runs everything on one computer: an embedded Postgres, the API with the web app,
and local workers, in one app for Windows, macOS and Linux. No Docker, no account.

### Download

Get it from the [GitHub Releases](https://github.com/pmknk/landed/releases) (`desktop-v*`):
the installer (`.exe`) or the zip on Windows, the `.dmg` or the zip on macOS (Apple silicon or
Intel), the `.AppImage` on Linux. The builds are not signed yet: macOS asks you to allow the app
in System Settings → Privacy & Security, Windows SmartScreen asks once. The Windows installer
and the macOS app update themselves (Settings → Desktop, or the "Restart to update" banner); the
AppImage and the Windows zip show a link to the new release instead.

### First run

Landed starts the database (port 54329), runs the migrations and starts the API and the app on
`http://127.0.0.1:4310`, only reachable from this computer. Then it asks for a workspace name,
your name and where your data lives, creates the workspace with you as its Owner and a first
local worker, `worker-1` (terminal allowed), and shows the setup checks: Claude Code (installed
and signed in), git, and optionally gh, uvx and npx. "Install Claude Code" runs
`npm install -g @anthropic-ai/claude-code` with the bundled Node after asking; "Sign in" opens a
terminal with `claude /login`. The checks are in Settings → Desktop later. After the first run
Landed signs you in by itself. If a port is taken, the startup screen says by what and offers
the next free one.

The API, the migrations and the workers run on a Node 26 that comes with the app, not on the
app's own Electron. Closing the window keeps Landed in the menu bar or tray, so workers keep
taking jobs; quitting while jobs run asks first (Wait for them / Quit anyway). Quitting takes a
second or two: the workers stop together (a job that runs is stopped and reported), then the
API and the database; the tray and a small window say "Shutting down…" meanwhile, and the
`main` log has the time of each step. If an earlier run did not stop cleanly (it was killed, or
Windows ended it), the next start stops what it left running — its API, workers and database,
only while they are still Landed's own — and a port another program holds is named on the
startup screen, never stopped.

### Local workers

Workers → "On this computer" lists the workers Landed runs here: their state, current job, CPU
and memory, Start/Stop/Restart, a live log, and their settings (terminal, start with Landed,
pages folders). "Add local worker" (or "+" next to Workers in the sidebar) adds one to four
identical workers at once and starts them. Each local worker has its own token (kept with the
operating system's protection), its own run folder `<data folder>/workers/<name>` and its own
log; one that stops by itself is started again after a short wait. "Choose folder" for a
repository on a local worker opens this computer's folder dialog directly.

### Where data and logs live

| System  | Data and settings                      | Logs                    |
| ------- | -------------------------------------- | ----------------------- |
| macOS   | `~/Library/Application Support/Landed` | `~/Library/Logs/Landed` |
| Windows | `%APPDATA%\Landed`                     | `%APPDATA%\Landed\logs` |
| Linux   | `~/.config/Landed`                     | `~/.config/Landed/logs` |

The data folder holds the database (`db/`) and the workers' run folders; you can pick another
one on the welcome screen. Logs (`main`, `api`, `database`, `worker-<name>`) are kept seven
days, with secret values masked.

### Workers on other machines (LAN)

Off by default: Landed listens only on `127.0.0.1`. Workers → Other machines → "Allow access
from my network" (or Settings → Desktop → Network access) asks first, then Landed also listens
on your network address. Only do this on a network you trust: anyone there with a worker token
can run jobs on this computer. Then create a token there and, on the other machine, run:

```sh
landed worker --token landed_wk_… --host http://<this computer's address>:4310
```

### Building it yourself

With Node 26 and npm, from a checkout:

```sh
npm install
npx nx run desktop:runtime    # bundled Node 26 (checked against SHASUMS256.txt), API, CLI, web app
npx nx run desktop:serve      # build and start the app from the checkout
npx nx run desktop:package    # installers for this system in dist/apps/desktop/release
```

CI (`.github/workflows/desktop.yml`) builds Windows, macOS (arm64, x64) and Linux and
publishes a release `desktop-v<version>`. To release, bump `version` in
`apps/desktop/package.json` and push to main: the tag and the release are made for you (a
pushed `desktop-v*` tag works too). "Run workflow" by hand only builds.

## Conductor (dynamic pipelines)

Conductor lets a Planner agent drive one ticket instead of a fixed pipeline. Open it from the
sidebar (**Conductor**), from a ticket (**Open in Conductor**, ⌘J opens a window of its own in
Landed Desktop, ⌥⌘J opens it in place) or at `/conductor/new`. Describe the outcome; the Planner
reads the ticket, the code (read only), your memories and what you have (agents in Landed,
repositories and machines, skills, MCP servers, tests and test environments), asks what it
cannot decide, and proposes a plan built from Landed blocks: agent steps, Write tests / Run
tests, Push & PR, flows, loops and "then one of" branches, a draft agent for this ticket when
nothing fits. In **Approve plan** mode (the default) you edit step instructions, ask for
changes or press **Run plan**; **Auto** runs at once; **Auto + confirm new agents** waits only
for draft agents. The approved plan runs on the normal run engine. When a step fails the
Planner proposes a replan as a diff; steers you type become rules on the steps. Limits (steps,
replans, budget, minutes) always stop for a person. At Done it can save the plan as a pipeline
and propose memories. A project can make a ticket type **Dynamic (Conductor)** in its settings.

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
