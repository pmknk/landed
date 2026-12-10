# Landed

Landed takes a ticket to a verified production deploy (spec, implement, verify, deploy).
The repo is an Nx monorepo (npm) and currently only a skeleton.

## Layout

- `apps/api`: NestJS API. `src/main.ts` sets the global `/api` prefix; `GET /api/health`.
- `apps/web`: React + Vite app. `src/main.tsx` mounts `src/app.tsx`.
- `apps/cli`: the `landed` command. `landed worker --token … --host …` (or `LANDED_TOKEN`,
  `LANDED_HOST`, `LANDED_API`) connects this machine to a workspace: says hello, sends
  heartbeats and runs its jobs one at a time (`src/jobs`: a ticket folder
  `<landed home>/tickets/<KEY>-<n>/` with a git worktree per project repository in
  `<repoKey>/` on branch `landed/<KEY>-<n>`, test runs in `tickets/test-<id>/`, removed after;
  `<landed home>` is `~/.landed` or `LANDED_HOME`; agents with `claude -p`, HTTP and script
  blocks; "Choose folder" opens this machine's folder dialog: osascript, zenity/kdialog or
  PowerShell; "Help me write" (`write` jobs) runs one `claude -p` with no tools, or read-only
  Read/Grep/Glob in the project's primary repository folder) until
  SIGINT/SIGTERM. `landed secret set|list|unset` keeps the worker's secrets in
  `~/.config/landed/secrets.json`; `landed mcp-tools` is the MCP server `claude` starts for an
  agent's block tools and `ask_person`. Run it from a checkout with `npm run landed -- worker …`.
- `apps/worker`: plain Node process for the server's background work (a stub for now).
- `packages/api/<context>`: DDD bounded contexts (`identity`, `workspace`, `worker`), wired in
  `apps/api/src/modules`.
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
