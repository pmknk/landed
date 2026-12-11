# Landed

Landed takes a ticket to a verified production deploy (spec, implement, verify, deploy).
The repo is an Nx monorepo (npm) and currently only a skeleton.

## Layout

- `apps/api`: NestJS API. `src/main.ts` sets the global `/api` prefix; `GET /api/health`.
- `apps/web`: React + Vite app. `src/main.tsx` mounts `src/app.tsx`.
- `apps/cli`: the `landed` command. `landed worker --token … --host …` (or `LANDED_TOKEN`,
  `LANDED_HOST`, `LANDED_API`) connects this machine to a workspace: says hello, sends
  heartbeats (each with the names of its secrets, never their values, and whether `gh` is
  signed in) and runs its jobs one at a time (`src/jobs`: a ticket folder
  `<landed home>/tickets/<KEY>-<n>/`, made by the first job; a git worktree of a repository in
  `<repoKey>/` on branch `landed/<KEY>-<n>` is made only when a job first needs that
  repository; a job with no repository runs in `_work/`; test runs in `tickets/test-<id>/`,
  removed after; `<landed home>` is `~/.landed` or `LANDED_HOME`; agents with `claude -p`,
  HTTP and script blocks; "Choose folder" opens this machine's folder dialog: osascript,
  zenity/kdialog or PowerShell, and reads the folder's `origin`; "Help me write" (`write`
  jobs) runs one `claude -p` with no tools, or read-only Read/Grep/Glob in the primary
  repository's folder) until SIGINT/SIGTERM. `landed secret set|list|unset` keeps the
  worker's secrets in `~/.config/landed/secrets.json`; `landed mcp-tools` is the MCP server
  `claude` starts for an agent's block tools and `ask_person`. Run it from a checkout with
  `npm run landed -- worker …`.
- Projects and repositories: a project is a process (name, ticket prefix, pipeline, ticket
  types) with an optional ordered list of default repositories (`repository_ids`, the first
  primary; none is fine for work without code). Repositories are workspace resources
  (`packages/api/project`, `/repositories` in the web app): a key, a name, a main branch, an
  optional remote URL and a folder per worker (`locations`). Pipeline and flow blocks refer to
  them by key; an agent or script block picks its repositories with `repos` (project
  defaults, specific, from the ticket, from data `@ref`, or none).
- Job claiming (`packages/api/run/src/application/worker-jobs/claim-job.use-case.ts`): a job
  records its `needs` (repository keys, secret names, GitHub). A worker may claim a job for it
  (a test run, a write-help or pick-folder job, or a job of a ticket pinned to it) or a job for
  no worker whose needs it has. A ticket is pinned to the worker of its first job that needs a
  repository; until then such a job goes first to the oldest suitable online worker that also
  has all of the ticket's repositories. A pinned ticket's job whose repository has no folder on
  its worker fails with a message that names both.
- Pushing is never implicit. Only the built-in **Push & PR** block (`push` jobs,
  `apps/cli/src/jobs/push.ts`) pushes: it commits what is uncommitted as `<KEY>-<n>: <title>`,
  runs `git push <remote> landed/<KEY>-<n>:landed/<KEY>-<n>` (never forced, never another
  branch, no tags; a remote branch that diverged fails) and opens or updates the pull request
  into the main branch with `gh` when it is signed in, else GitHub's REST API with the worker
  secret the block names (`GITHUB_TOKEN` by default). The only other job that pushes is
  `exportSkill` (below), and only its own `landed/skill-<folder>` branch.
- Skills (`packages/api/library`, `/skills`): a skill is a Claude Code skill folder (SKILL.md
  frontmatter + body, other files), written to runs by `skillFolderFiles` in contracts. A
  skill is a workspace skill (`source` null) or linked to a repository's folder
  (`source {kind:'repository', repositoryId, path, commit}`): linked skills are read-only;
  **Sync now** reads the main branch and saves a new version; **Unlink** sets `source` null.
  Repository jobs are test runs for an Owner or Admin only (`NotAllowedToUseRepository`, 403):
  `scanRepo` (`apps/cli/src/jobs/repo-skills.ts`) reads `.claude/skills/*/` and
  `.claude/agents/*.md` from the main branch only (`git ls-tree` / `git show <main>:<path>`;
  files over 256 KB, binary files and over 2 MB per skill are skipped and reported);
  `exportSkill` writes a skill in a throwaway worktree `<landed home>/exports/<id>/` on
  `landed/skill-<folder>` (fails if that branch diverged from main), `git add` of that folder
  only, commits "Add/Update skill <name> from Landed", optionally pushes only that branch
  (never forced) and opens a PR the way Push & PR does, then removes the worktree and keeps
  the branch. A dry run first reads what the path has on main. Agent files import as copies
  (`shared/lib/scanned-agent.ts` maps `tools` onto access settings).
- Markdown: `Markdown` / `MarkdownEditor` in the design system (react-markdown + GFM, raw HTML
  skipped, only http(s)/mailto links, images shown as links, lowlight highlighting loaded
  lazily); `TranslatedMarkdownEditor` / `TranslatedMarkdown` in the shell. Dialogs size to
  their content (max 85dvh): header and footer stay, one `DialogBody` scrolls; nothing inside
  a dialog sets its own max-height.
- The built-in **Wait** block holds no process: the ticket is `waiting`, its next look is
  `tickets.wake_at`, and the API's `WaitScheduler` (every 2 s) wakes due tickets. A CI wait
  sends a short `ciPoll` job (`gh run list --commit <sha>` / the REST API) each time; a timer
  is done at its time; a webhook wait is moved on by a signed call to
  `POST /api/hooks/wait/<token>` (`X-Landed-Signature: sha256=<HMAC of the body>`, secret in
  pipeline's `wait_hooks`). CI and webhook waits time out.
- Limits: an agent's `maxTurns` / `maxSpendUsd` (null = no limit: `claudeCommandArgs` omits
  the flag) and `maxMinutes` (null = none; the worker's `MaxTimeClock` stops the `claude`
  process group and fails the job "Stopped after N minutes (Max time)"; the clock pauses while
  `ask_person` waits). A test run puts a safety cap (40 turns / $2) in place of "no limit"
  (`testRunLimitsOf`); write-help and skill pick tests keep their own fixed limits. A project's
  optional `maxSpendPerTicketUsd` is copied to a ticket (or task) when it starts
  (`tickets.budget_cents`); the engine checks it before each new job (never during one) and
  sticks the ticket with `ticketBudget`; the Inbox raises it (`raiseBudget`), goes on once
  (`continueOnce`) or stops.
- `apps/worker`: plain Node process for the server's background work (a stub for now).
- `packages/api/<context>`: DDD bounded contexts (`identity`, `workspace`, `worker`, `library`,
  `project`, `pipeline`, `run`), wired in `apps/api/src/modules`.
- Root config: `nx.json`, `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc`.

Build, serve and lint targets are inferred by the Nx plugins in `nx.json` (webpack for api, cli and
worker, vite for web, eslint); each `project.json` lists them and overrides `serve` where needed.

## Commands

- `npm install`
- `npm run build` / `npm run lint` / `npm run typecheck` (all apps, via `nx run-many`)
- `npm run format` (Prettier write), `npm run format:check`
- `npm run dev:api` / `npm run dev:web` / `npm run dev:worker`
- `npm run landed -- worker --token <landed_wk_…>`: builds the CLI and connects a worker
- One project: `npx nx run <api|web|cli|worker>:<target>`

## Conventions

- Node 26 (`.nvmrc`); dependency versions are pinned in the root `package.json`.
- TypeScript is strict; no `any`. Every app has a `typecheck` target that must pass.
- Prettier: 4-space indent, single quotes, semicolons, trailing commas, printWidth 100.
- ESLint flat config: the root `eslint.config.mjs`, extended by each app's own config.
- Keep apps independent; shared code goes into a library only when a second app needs it.
- Run build, lint and typecheck before committing.
