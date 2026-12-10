# Landed

Landed takes a ticket all the way to a verified production deploy: it writes the spec,
implements the change, verifies it and deploys it. This repository is the starting skeleton:
an Nx monorepo with three apps and no product code yet.

## Apps

| App           | What it is                                              | Dev URL / output                 |
| ------------- | ------------------------------------------------------- | -------------------------------- |
| `apps/api`    | NestJS HTTP API with `GET /api/health`                  | http://localhost:3000/api/health |
| `apps/web`    | React + Vite single page that renders "Landed"          | http://localhost:4200            |
| `apps/cli`    | The `landed` command: `landed worker` connects a worker | `dist/apps/cli/main.js`          |
| `apps/worker` | Plain Node TypeScript process for background work       | logs `Landed worker started`     |

## Install

Requires Node 26 (see `.nvmrc`) and npm.

```sh
npm install
```

## Run

```sh
npm run dev:api      # build and start the API on port 3000 (PORT overrides it)
npm run dev:web      # start the Vite dev server on port 4200; /api is proxied to the API
npm run dev:worker   # build and start the server's background worker; stop it with Ctrl+C
```

Connect this machine to a workspace (the token comes from the web app's "Connect a worker"):

```sh
npm run landed -- worker --token landed_wk_… --host http://localhost:4200
```

A project is a process: a name, a ticket prefix, a pipeline and ticket types. It may name
default repositories (the first is primary), or none for work without code (QA, support, ops).
Repositories belong to the workspace (the Repositories page): each has a key, a main branch and
the folder it is cloned in on each worker. A step that needs a repository runs on a worker that
has it; a ticket stays on the worker of its first such step. Steps without repositories (an
HTTP block, an agent with "None") run on any online worker that has the secrets they read.

The worker keeps each ticket's work in its own folder, with a worktree of each repository a step
used, on the ticket's branch:

```text
~/.landed/                 # or LANDED_HOME
└── tickets/
    ├── WEB-12/            # $LANDED_TICKET_DIR for the ticket's script blocks
    │   ├── api/           # worktree of the repository keyed "api", branch landed/WEB-12
    │   ├── web/           # $LANDED_REPO_WEB
    │   └── _work/         # where a step without repositories runs
    └── test-<id>/         # a test run's worktrees, removed with their branches afterwards
```

A worktree is made from its repository's main branch the first time a job needs it and is
reused afterwards. The worker never pushes and touches no branch but `landed/…`.

## Check

```sh
npm run build        # build all apps into dist/apps/<app>
npm run lint         # ESLint on all apps
npm run typecheck    # tsc --noEmit on all apps
npm run format       # Prettier on the whole workspace
```
