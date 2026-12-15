# Landed

Landed takes a ticket to a verified production deploy (spec, implement, verify, deploy).
The repo is an Nx monorepo (npm) and currently only a skeleton.

## Layout

- `apps/api`: NestJS API. `src/main.ts` sets the global `/api` prefix; `GET /api/health`.
- `apps/web`: React + Vite app. `src/main.tsx` mounts `src/app.tsx`.
- `apps/desktop`: Landed Desktop (Electron, README "Landed Desktop"). The main process
  (`src/main`) starts an embedded Postgres (`embedded-postgres`, 127.0.0.1:54329), runs
  `tools/db-migrate.mjs`, starts the API (`LANDED_WEB_DIR` serves the web app, `LANDED_API_HOST`,
  `LANDED_DESKTOP_SECRET` enables `POST /api/desktop/session`: loopback + secret, local Owner)
  on 127.0.0.1:4310 and manages local workers (`landed worker` children with an IPC status
  channel, `apps/cli/src/worker/desktop-status.ts`), all on a bundled Node 26
  (`scripts/fetch-node.mjs`, `prepare-runtime.mjs`). Quit (`controller.shutdown`, each step timed
  in the main log, "Shutting down…" in the tray and the startup window): workers in parallel
  (`landed-worker-stop` over IPC; 3 s, 6 s on a job, then the process tree is killed —
  `processes.ts` `stopChild`), the API (`landed-api-stop` over IPC, it closes with
  `forceCloseConnections`; 3 s), the database (`pg_ctl stop -m fast`, then immediate, then the
  tree). Start first stops an earlier run's leftovers (`leftovers.ts`: pids in
  `<userData>/processes.json`, only while their command line is still ours; a Postgres on our
  data folder by `postmaster.pid`); a port held by our own leftover offers "Stop it and retry",
  another program's is named and never stopped. The web app reaches it through
  `window.landedDesktop` (preload; types `contracts/desktop/desktop-bridge.ts`; web helpers in
  web-shell `desktopBridge`).
- `apps/cli`: the `landed` command. `landed worker --token … --host …` (or `LANDED_TOKEN`,
  `LANDED_HOST`, `LANDED_API`) connects this machine to a workspace: says hello, sends
  heartbeats (each with the names of its secrets, never their values, and whether `gh` is
  signed in) and runs its jobs one at a time (`src/jobs`: a ticket folder
  `<landed home>/tickets/<KEY>-<n>/`, made by the first job; a git worktree of a repository in
  `<repoKey>/` on branch `landed/<KEY>-<n>` (from the freshly fetched remote main) is made only
  when a job first needs that repository, and removed by Landed after the ticket finished (see
  Ticket folders); a job with no repository runs in `_work/`; test runs in `tickets/test-<id>/`,
  removed after; `<landed home>` is `~/.landed` or `LANDED_HOME`; agents with `claude -p`,
  HTTP and script blocks; "Choose folder" opens this machine's folder dialog: osascript,
  zenity/kdialog or PowerShell, and reads the folder's `origin`; "Help me write" (`write`
  jobs) runs one `claude -p` with no tools, or read-only Read/Grep/Glob in the primary
  repository's folder) until SIGINT/SIGTERM. `landed secret set|list|unset` keeps the
  worker's secrets in `~/.config/landed/secrets.json`; `landed mcp-tools` is the MCP server
  `claude` starts for an agent's block tools and `ask_person` (`--mode chat`: the read-only
  Ask AI tools). Run it from a checkout with `npm run landed -- worker …`.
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
  its worker fails with a message that names both. The claim is a long poll
  (`ClaimJobInput.waitSeconds`, up to `LONG_POLL_SECONDS` = 25; the answer carries
  `LONG_POLL_HEADER`): `apps/api/src/common/http/long-poll.ts` holds it until the in-process wake
  bell (`common/platform/app-wake-bell.ts`, key `jobs:<workspaceId>`, rung by the job repository
  and the run transaction after commit for each job written as queued) rings, re-reading every
  5 s; without the header (an older API) the worker polls every `JOB_POLL_SECONDS`. Light jobs
  (`LIGHT_JOB_KINDS`: scans, reads, listTools, prStatus, openFolder) run beside the worker's one
  job, up to 4 at once (a second lane claims with `lightOnly`); only the one job is reported to
  Landed Desktop.
- Ticket folders (`apps/cli/src/jobs/workspace.ts`, `ticket-folder.ts`, contracts
  `run/ticket-worktree.schema.ts`): a NEW ticket branch starts from a fresh main — the worker
  runs `git fetch --quiet --no-tags <remote> <main>` in the repository folder (30 s timeout;
  the remote whose URL is the repository's remote URL, else `origin`), which only moves the
  remote-tracking ref (no pull, no checkout in the person's folder), and makes the branch
  `--no-track` from `<remote>/<main>`; without a remote or when the fetch fails, from the local
  main, and the log says which ("made landed/WEB-12 from origin/main (fetched)"). Existing
  ticket branches are never rebased; changes are counted from the newer merge base of the local
  and remote main. Every ticket job reports its folder in its progress (`workspace`: ticket
  folder, the worker's home, each worktree's key/path/branch); `ReportJobProgress` keeps it in
  `ticket_worktrees` (migration `run/0010`, one row per top ticket — a child run's report goes
  to its parent), so the ticket page's "Where the work lives" card shows the worker, the folder
  (`~/…`, copy button) and each worktree even while the worker is offline. "Open on the
  machine" (`POST …/tickets/:number/worktree/open`, any member) queues an `openFolder` test run:
  the worker opens the path only if it is inside `<landed home>` or one of its registered
  repository folders (`allowedRoots`), with `spawn` and an argument array (macOS `open -a`,
  Linux `code`/`cursor`/`x-terminal-emulator`…/`xdg-open`, Windows `Code.exe`/`wt.exe`/
  `explorer.exe`), and fails with "… is not installed on this machine" when the app is missing;
  `LANDED_OPEN_DRY_RUN=1` on the worker only logs the command. The kind is generic (`app` +
  `path`, also accepted by `POST …/test-runs`) so other pages can reuse it. "Remove worktree"
  (ticket header's "More actions", `POST …/worktree/remove`, refused with `TicketBusy` while the
  ticket runs/waits or has a job that is not over) queues a `removeWorktree` test run on the
  worker that holds the folder: the worker derives the folder from the ticket's branch (never a
  path from Landed), checks it is inside `<landed home>/tickets`, runs `git worktree remove
--force` + `git worktree prune` for each worktree and removes the folder; the branch stays
  (local and remote) and "Start again" checks it out again. `FinishJob` then sets
  `ticket_worktrees.removed_at`. Clean-up: the API's `WorktreeCleanUp` (hourly, first a minute
  after start) asks the online worker of each folder whose ticket is done or stopped and
  finished more than `LANDED_KEEP_TICKET_DAYS` days ago (API env, default 7, 0 = never) for a
  `removeWorktree` job (created by the worker's creator; asked again at most once a day). The
  worker runs one job at a time, so no job runs in a folder while it is removed.
- Pushing is never implicit. Only the built-in **Push & PR** block (`push` jobs,
  `apps/cli/src/jobs/push.ts`) pushes: it commits what is uncommitted as `<KEY>-<n>: <title>`,
  runs `git push <remote> landed/<KEY>-<n>:landed/<KEY>-<n>` (never forced, never another
  branch, no tags; a remote branch that diverged fails) and opens or updates the pull request
  into the main branch with `gh` when it is signed in, else GitHub's REST API with the worker
  secret the block names (`GITHUB_TOKEN` by default). The only other job that pushes is
  `exportSkill` (below), and only its own `landed/skill-<folder>` branch.
- Skills (`packages/api/library`, `/skills`): a skill LIVES where it is; Landed is one control
  panel over every place and never copies a repo's skills. Locations (`SkillLocationKind`,
  `contracts/library/skill-location.schema.ts`): **Landed** (the `skills` table: SKILL.md
  frontmatter + body, nested files with an `executable` flag, binary files by
  `blob {sha256,size}` in `skill_blobs` (bytea, per workspace, content-addressed; 5 MB per file,
  20 MB per skill, uploaded as base64 to `POST …/skills/blobs`, read by workers at
  `GET /api/worker-api/skill-blobs/:sha256`), written to runs by `writeSkill` in
  `apps/cli/src/jobs/skill-folders.ts`); **Repo** (`<repo>/.claude/skills/<folder>/`, index
  row in `repo_skills`, metadata only: name, description, invocation, files' path/size/binary/
  executable, commit); **Global** (`~/.claude/skills/<folder>/` on a worker, `global_skills`,
  only for a worker whose `show_global_skills` is on — Workers page, set by an Owner, an Admin
  or the worker's creator; never used in runs, never assignable). The index is filled by
  `scanRepo` (main branch only, `git ls-tree`/`git show`) and `scanGlobal` jobs, recorded by
  `FinishJob` through `SkillIndexSink`; it is refreshed on demand (`POST …/skills/index/refresh`,
  Refresh on the Skills page and a skill's page), on worker hello and when the opt-in is turned
  on (`RunModule.onModuleInit` subscribes to `WorkerGreeted` / `WorkerSettingsChanged`).
  Content of a Repo/Global skill is read live by a `readSkill` test run on a worker that has it
  (`LiveSkill`, binary files in base64) only when someone opens it; offline → "Worker offline —
  can't open" with the indexed file list. Scan/read limits: text 1 MB, binary 5 MB, 20 MB per
  skill; what is left out is reported. Agents reference skills (`agents.skills`, `SkillRef`:
  `{kind:'landed', skillId}` or `{kind:'repo', repositoryId, folder}`). **How runs pick repo
  skills** (`run-agent.ts` `addRepoSkills`): Landed skills go into the run plugin; each assigned
  Repo skill whose repository is among the step's repositories is copied from THE TICKET'S
  WORKTREE (its branch, not main) into the plugin — unless the agent's `useRepositorySkills`
  is on, when Claude Code loads every repo skill itself and nothing is copied twice; a folder
  the branch lacks logs "Skill <folder> not found in <repo> at <branch>" and the run goes on; a
  repo the step doesn't use is skipped (debug line, `LANDED_DEBUG`). A `skills` run event lists
  what the run had; the timeline shows "Skills: x (Landed), y (hortus @ landed/THR-12)". Agent
  test runs follow the same rules. "Copy to Landed" (one or in bulk) makes a Landed skill from
  Repo/Global ones; a Repo skill is edited through a branch and pull request (below).
  Repository jobs (`scanRepo`, `exportSkill`) are test runs; `exportSkill` is for an Owner or
  Admin only (`NotAllowedToUseRepository`, 403): it writes a skill (bytes and exec bits kept)
  in a throwaway worktree `<landed home>/exports/<id>/` on `landed/skill-<folder>` (fails if
  that branch diverged from main), `git add` of that folder only, commits "Add/Update skill
  <name> from Landed", optionally pushes only that branch (never forced) and opens a PR the way
  Push & PR does, then removes the worktree and keeps the branch. A dry run first reads what
  the path has on main. Agent files import as copies (`shared/lib/scanned-agent.ts` maps
  `tools` onto access settings). Linked skills are gone: migration `library/0006` turned each
  into its Repo skill's index row and the agents' references, and deleted the synced copy.
- Repo edits (`apps/cli/src/jobs/repo-write.ts`, contracts `item-location.schema.ts`): a Repo
  skill, agent or instruction file is changed (put or remove) only on Landed's own branch
  `landed/<kind>-<name>` (`changeBranchOf`) in a throwaway worktree
  `<landed home>/item-writes/<id>`, started from that branch when the remote has it and main
  lacks it, else from main; `git add` of that path only, push of that branch only, NEVER
  forced; then an existing PR is reused or `gh pr create` (REST API with the worker secret
  without `gh`). Every path is checked (`..`, absolute paths and symlinks escaping the item
  folder are refused). `writeRepo` / `prStatus` are test runs (Owner or Admin); each change is
  a `repo_changes` row whose state (pushed / open / merged / closed) `prStatus` refreshes, so a
  page shows "Changes in PR #N" and the list "Pending in PR #N" (a new item exists only on its
  branch until merged). New skill / New instruction can save "in repository X" this way.
- Copy to… / Move to… / Merge (`features/transfer-item`): any skill, agent or instruction to
  Landed, a repository (PR as above) or Global (`writeGlobal`, `jobs/global-write.ts`: atomic —
  written to `~/.claude/.landed-tmp-<job>` then renamed, never through a link under
  `~/.claude`, only after a confirm dialog naming the worker and path). A conflict shows a
  per-file diff, then overwrite / rename to `-2` / cancel. Moving a Landed skill that agents
  use offers to repoint them to the new place or keep the Landed copy; Landed agents and
  instructions are copy-only. Duplicates (same folder or file name, case aside; `CLAUDE.md`
  and Landed `claude` match) get a badge, a filter and a merge view (`/skills/merge/$folder`,
  `/agents/merge/$name`, `/instructions/merge/$name`): every copy read live, a per-file choice,
  a target, optional removal of the other copies.
- Changing an existing machine skill or agent file: Ask AI's `updateMachineItem` proposal
  (`apps/api/src/modules/assistant/proposals/machine-proposals.ts`; the card diffs against the
  file read live when Ask AI runs on that worker, else the scanned agent text) is applied as a
  `writeGlobal` with `keepOtherFiles` (only that file is replaced, atomically, in place; a
  skill's other files stay; the item must exist); Apply waits up to a minute for the job and
  reports the worker's error, never success without a write. Every `writeGlobal` finishes with
  a fresh `scanGlobal` of the machine, recorded at once (`FinishJob` `machineScanned`, opted-in
  workers only). Agent chats cannot change skills or agents (their skills are a throwaway copy,
  `~/.claude` is outside their folders): their prompt says so and where it is done instead.
- MCP servers an agent file or a skill needs (contracts `library/mcp-needs.ts`, worker
  `jobs/agent/mcp-needs.ts`): frontmatter `mcp_servers` / `mcpServers` / `mcp-servers` / `mcp`
  (one name, comma-separated, `[a, b]` or a YAML list) and `mcp__<server>__*` (whole server) or
  `mcp__<server>__<tool>` entries in `tools` / `allowed-tools`. A step's machine or repository
  agent file and every skill it gets (Landed, repository, machine) are read; each server the
  step does not have yet is attached as a server from workers, copied from THIS worker's Claude
  Code config (same name, type, URL and headers, same HOME: Claude Code keys its stored OAuth
  tokens `<name>|sha256({type,url,headers})` in its config folder, so a signed-in server stays
  signed in), and `mcp__<server>` goes into `--allowedTools` (also for a machine/repository
  agent's own tool list). A server the worker lacks logs "skill X needs MCP server Y, not
  available on worker Z" (and a warning). Agent chats do the same for their skills. A machine
  or repository agent's page shows the servers it needs and whether its worker has them.
- Agents and instruction files outside Landed are indexed like skills: `scanRepo` reads
  `.claude/agents/*.md`, the root `CLAUDE.md`, nested `CLAUDE.md` files (named by path,
  `e2e/CLAUDE.md`; not in hidden folders or `node_modules`, at most 50) and
  `.claude/rules/**/*.md`; `scanGlobal` reads
  `~/.claude/agents/*.md` and `~/.claude/CLAUDE.md`; rows in `indexed_items` (text kept, 256 KB
  per file); a `readItem` test run reads one live. The Instructions, Skills and Agents pages
  share `widgets/library-groups` (`LibraryGroups`): sections Landed → Repositories (a foldable
  group per repository, `CLAUDE.md` pinned first, an empty one is one muted line) → Machines (a
  group per opted-in worker), jump links with counts, one search over every group (headings
  kept, empty groups hidden), groups over 8 items show 6 + "Show all N"; folds are kept in
  `localStorage` `landed.library.groups.<page>`. Rows: source chip, Open, Copy into Landed
  (`useCopyFileIntoLanded` / `useCopySkillIntoLanded`, the transfer dialogs with `toLanded`),
  Test run on agents (a machine's agent file only on its worker; the file as `mappedAgentOf`
  maps it). A source row whose name Landed also has says "copied to Landed"; when an agent lists
  a Repo skill and its same-folder Landed copy, the Landed one wins (runs leave the Repo one
  out; the skills picker says so), and the map's agent picker marks repository agents Landed
  has a copy of. Copying an agent file into Landed maps name, description, model, tools and skills and
  reports (and keeps as a comment) what it could not map (`model/agent-file.ts`).
- Instructions (`/instructions`, `instructions` table, migration `library/0010`): a Landed
  instruction is a name + Markdown body with versions; Repo ones are a repository's root
  `CLAUDE.md` and `.claude/rules/*.md`; Global is `~/.claude/CLAUDE.md` (never used in runs).
  Agents attach `instructionRefs` (`{kind:'landed', instructionId}` or
  `{kind:'repo', repositoryId, name}`). In runs Landed instructions are appended to the agent
  file (`## Instructions: <name>`, `run-folder.ts`); repo files are NOT injected — Claude Code
  loads `CLAUDE.md`/rules itself from the cwd (the primary repo's worktree) and from `--add-dir`
  repos (`CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`) — `run-agent.ts` `logInstructions`
  only checks the ticket worktree has them when the step uses that repo. An `instructions` run
  event and the log line "Instructions: x (Landed), y (hortus @ landed/THR-12)" list them.
- **Memory** (contracts `library/memory.schema.ts`, `packages/api/library/src/{domain,application}/memory`,
  tables `memories`, `memory_uses`, `memory_pins`, migration `library/0011`; project setting
  `agentMemories` in `project/0007`): a memory is a slug name unique per scope, a description
  (≤200, what Claude reads to decide whether to open it), a Markdown body (≤20k), a scope
  (`workspace` | `project` | `repository` by key) and a status (`approved` | `draft` |
  `outdated`; outdated ones are hidden from agents). Like agents and skills, every member reads
  them (and pins them on tickets); only an Owner or an Admin creates, edits, approves, marks
  outdated, deletes (discards a draft) or promotes one (`NotAllowedToEditLibrary`, 403; the web
  app's `useCanEditMemories` hides those actions and shows the editor read only). Agents' drafts
  come only through the worker API (`save_memory`). Agent jobs carry `memory: {alwaysReads,
canSave}` from the block's `memories` / `canSaveMemories`; the worker fetches the context
  (`worker-api/jobs/:jobId/memory`) and adds a "## Memory" prompt section — name — description of
  every approved in-scope memory, the pinned (ticket) and "Always reads" ones in full — plus the
  `read_memory` / `search_memory` (and, when it may save, `save_memory`) MCP tools; saves are
  drafts unless the project says "Save directly". Uses are recorded per job (`memory_uses`).
  Drafts get a possible `conflict` (same name, or much the same description). Web:
  `/memory` and `/memory/$memoryId` (web-library; "Promote to rule…" writes CLAUDE.md or a
  `.claude/rules/` file through the `writeRepo` job), the New ticket dialog's Memory picker
  (`CreateTicketInput.memoryIds`: `CreateTicket` pins them before the ticket is saved, so its
  first job has them; "Pin memory" on a ticket uses `PUT memories/tickets/:ticketId/pins`), the ticket page's Memory
  section and "Save as memory" on an agent run, the inspector's Memory section, Inbox's Memory
  tab with Compare. The shared pieces are web-library `entities/memory` exports. Ask AI reads
  them with `list_memories` / `get_memory`. A body that looks like a key or token is warned
  about (`looksLikeSecret`), never refused.
- Markdown: `Markdown` / `MarkdownEditor` in the design system (react-markdown + GFM, raw HTML
  skipped, only http(s)/mailto links, images shown as links, lowlight highlighting loaded
  lazily); `TranslatedMarkdownEditor` / `TranslatedMarkdown` in the shell. Code: the design
  system's `CodeEditor` (CodeMirror 6 in a lazy chunk, `components/CodeEditor`; languages
  bash/javascript/python/json/yaml/markdown/plain, `tokens` placeholders, JSON problems from
  the page-loaded `jsonProblemsOf` so forms can refuse Save, `singleLine` for expressions,
  full screen with insertables/outputs; colours in `styles/code-editor.css`), shell
  `TranslatedCodeEditor`; `MarkdownEditor editor="code"` for instructions and skill files,
  never for prose (tickets, memory). Dialogs size to
  their content (max 85dvh): header and footer stay, one `DialogBody` scrolls; nothing inside
  a dialog sets its own max-height.
- Page height: the window scrolls for long pages; a page that should fill the window (an agent
  chat, a worker's terminal, a page view) spreads the shell's `FILLS_FRAME` on its filling
  element, and from 51.25rem (where the navigation sits beside the page) the frame is the
  window's height, `main` scrolls inside itself only if needed, and each element between the
  page root and it is a `min-[51.25rem]:flex-1 min-[51.25rem]:min-h-0` flex column. The
  pipeline and flow maps, stacked below `lg`, use `FILLS_FRAME_FROM_LG` and `lg:` instead.
  Inner scrollers are `relative`, so `sr-only` (absolute) text inside them cannot stretch
  `main` (it gave chats a second, page-wide scrollbar).
  Resizable panels use the design system's `ResizeHandle` (Ask AI's panel, the map's settings
  panel, whose width is kept in `localStorage` `landed.pipeline.sidePanelWidth`).
- **New agent on the map**: the agent block's picker ends with "New agent…" (and a `+` beside
  it) for an Owner or Admin; it opens web-library's `QuickAgentDialog` (name, description,
  model, files, sub-agents, instructions with "Help me write", skills; the rest at a new
  agent's defaults), which creates the agent, puts it in the agent list's query data and picks
  it in the block (the map stays unsaved). web-pipeline only knows the `NewAgentSlot` the app
  routes pass (`PipelineEditor`/`SubPipelineEditor` `newAgent`, a React context inside).
- **MCP servers** (contracts `library/mcp-server.schema.ts` + `mcp-filter.ts`, library
  `application/mcp-servers`, table `mcp_servers` and `agents.mcp_servers`, migration
  `library/0013`; web `/mcp-servers`, `/mcp-servers/$serverId`): a whole MCP server agents may
  use, beside single-tool MCP blocks (which keep working). Name (`McpServerName`, never
  `landed`), description, stdio command/args/env or http URL/headers (values read worker
  secrets by name, `{secret, prefix}`), `readOnlyTools` a person marks. Owner/Admin only to
  create, edit, delete or test. "Test connection" = `listTools` test run with `mcpServerId`
  (the API swaps in the stored server); `FinishJob`/`FailJob` record the tools (name,
  description, annotations) or the plain error on the server through run's `McpServerTests`
  port. Agents attach `mcpServers: [{serverId, mode all|only|exclude, tools}]`; jobs carry
  `AgentJobSpec.mcpServers` (also test runs and Chats); the worker (`run-folder.ts`
  `runMcpServersOf`) writes them into the run's MCP config (a library server replaces a block's
  server of the same name), `mcpServersAccessOf` gives `--allowedTools` `mcp__<server>` (all,
  exclude) or `mcp__<server>__<tool>` (only), excluded tools to `--disallowedTools`, and the
  agent file's `tools` both forms; a `mcpServers` run event shows on the Run tab and timeline.
  stderr of a server has secret values masked. Ask AI: `list_mcp_servers` (fenced), proposal
  `createMcpServer` (confirm, Undo deletes) and `updateAgent.changes.mcpServers` (widening
  needs the extra confirm).
- **MCP server templates** (contracts `library/mcp-templates.ts`, data only): `MCP_TEMPLATES`
  (Jira, Confluence, Linear, GitHub, GitHub (Docker), GitLab, Sentry, Notion, Slack, Postgres,
  Playwright, Figma; hosted OAuth-only ones as `support: 'needsSignIn'`, shown greyed with
  "Use … instead"), each with category, lucide icon key, transport/command/args/url, `fields`
  (text or toggle with on/off values) as `{field}` placeholders in args/url/env/headers (an
  entry that comes out empty, or whose `when` field is blank, is left out), `secrets` (worker
  secret suggested name + prefix), `prerequisites` (`MCP_PREREQUISITES`: uvx, node, docker),
  token link and steps, `defaultFilter` (readOnly|all), `sources` and `verified`.
  `mcpServerFromTemplate(McpTemplateUse)` makes the settings; the server keeps `templateId`
  (`mcp_servers.template_id`, migration `library/0014`; "From template: Jira" on its card and
  page). Web: "New MCP server" opens the gallery (search, categories, "Custom server"); a
  template's form shows its fields, the secret names with `landed secret set` commands and
  which workers have them, prerequisites and the token link, then creates the server, runs
  Test connection on the picked worker and offers "Attach to an agent…" (the template's filter:
  read-only tools only, or all). Ask AI: `list_mcp_templates` (answered on the worker from the
  catalog) and `createMcpServer.template` `{templateId, values, secretNames}` instead of
  `settings`.
- **MCP servers from workers** (contracts `library/worker-mcp.schema.ts`, library
  `application/mcp-servers/worker-mcp.use-cases.ts`, tables `worker_mcp_servers`,
  `worker_mcp_server_hosts`, `worker_mcp_scans` in migration `library/0015`; worker
  `apps/cli/src/mcp/`): servers Claude Code itself has on a worker's machine — user scope
  `~/.claude.json` `mcpServers`, and for each repository folder Landed knows there its
  `projects[<folder>].mcpServers` (local) and `<folder>/.mcp.json` (`$CLAUDE_CONFIG_DIR` honoured).
  The worker reads the FILES for names/scopes on start, every 10 min, on a file change and
  when asked (`GET worker-api/mcp-servers/requests?waitSeconds=25`, held open by the API until a
  person asks — the wake bell `mcp` — or 20 s polls against an older API: repositories, `rescan`, `listTools`
  names) and posts `worker-api/mcp-servers/report`: name, scope (`user` | `repo:<key>`), transport,
  and — only for servers a person asked to list — tools (name, description, annotations) from a
  local `tools/list` (30 s, stderr not read, errors in plain words with definition texts masked).
  Commands, args, URLs, env and headers NEVER leave the machine and are never logged. The MCP
  servers page's "From workers" section (`workerServers` in `McpServerList`): Refresh, List tools,
  "Enable for agents" (Owner/Admin, confirm, `enabled_by/at` kept; off by default). Agents attach
  one by its id like a library server (`AgentMcpServer`); a disabled one is refused
  (`WorkerMcpServerNotEnabled`, 409; one already attached may stay). Jobs carry
  `AgentJobSpec.workerMcpServers` ({name, filter, knownTools, enabled}) and
  `JobNeeds.mcpServers` (names; `ClaimJob`/`preferredWorker` prefer an online worker whose report has
  them all, else any after `PREFERRED_WORKER_MS`). The worker copies the definition from ITS OWN
  config (`findClaudeMcpServer`: the job's repositories' local, then project, then user; `${VAR}`
  expanded) into the run's MCP config (`runMcpServersOf`), or fails "playwright is not configured in
  Claude Code on build-box." / "… is turned off for agents"; a library server of the same name wins
  (logged). `runMcpAccessOf` gives the allowed/denied tools; the `mcpServers` run event marks them
  `worker`. Repository setting `useMcpJson` ("Use the repository's .mcp.json", Owner/Admin, migration
  `project/0008`, `JobRepository.useMcpJson`): a repository agent step then gets its worktree's
  `.mcp.json` servers (`repo-agent.ts`; a file without `tools` may use them all, else the
  `mcp__<server>…` it lists). Ask AI's `list_mcp_servers` adds `workerServers` (names/tools only);
  attaching one is a widening (extra confirm).
  **Status per worker** (library migrations `0016`, `0017`, columns on `worker_mcp_server_hosts`;
  worker `apps/cli/src/mcp/worker-mcp-sync.ts`): every scan (and "Re-check" = `…/list-tools`,
  "Refresh and check all") first asks CLAUDE CODE ITSELF — `claude mcp list`
  (`mcp/claude-mcp-list.ts`, 120 s, in the home folder for user scope and in each repository folder
  with servers of its own; a user server "Not checked" in an untrusted home is taken from a
  repository folder's run). Its lines are `<name>: <command or URL> - <status>` (`✓ Connected`,
  `! Needs authentication`, `✗ Failed to connect`, `⏸ Pending approval…`, `⊘ Disabled…`,
  `- Not checked (folder not trusted…)`): parsed in memory for `{name, status}` only (the line
  holds the definition) — never logged, stored or sent; an unknown line falls back. Claude Code's
  word wins (`mergeOutcome`, `statusSource: claudeCode`): it uses its stored OAuth sign-ins (and
  renews them with the refresh token headless) and its own way of starting servers, as runs do.
  Then the worker's OWN check (`checkServer`, 4 at once) for tools and as the fallback status
  (`statusSource: landed`): stdio 90 s, package runners 180 s (`installsPackages` also sees
  `cmd /c npx`, `cmd.exe /d /s /c "…"`, `powershell -Command`, `bash -c`; `wrappedCommand`),
  http/sse 30 s; `resolveCommand` (`mcp/command-path.ts`, PATH + PATHEXT). A connected server's
  tools are kept for an hour on periodic scans. An OAuth server Claude Code reports connected
  (own check 401) is `connected` with `signIn: signedIn` (UI note: renew with `claude` → /mcp →
  Re-authenticate on that worker; "Or set up with an API token…"). Its tools come from real runs:
  `system/init` (`tools` `mcp__<server>__<tool>`, `mcp_servers[].status`) is read by
  `rememberRunInit` (`worker-mcp-status.ts`, agent and chat streams) and reported as `runTools`
  (a light report, no re-check); views fall back to them (`toolsOnAnyWorker`), and runs use them
  (`toolNamesHere` in `run-folder.ts`). `needsSignIn` = Claude Code says it needs authentication
  (`signIn` from `~/.claude/.credentials.json` `mcpOAuth` key presence/`expiresAt` only; macOS
  keychain never read). `suggestedTemplate` from the URL host (`MCP_TEMPLATE_BY_HOST`;
  `LANDED_MCP_HOST_ALIASES` maps a host for trying it out). UI: a row per worker with
  `McpStatusChip` ("Connected (Claude Code) · N tools", "Connected · N tools seen in a run",
  "Needs sign-in", "Failed: …"), tools, "checked …"; a sign-in explainer (sign in with `claude` →
  /mcp on that machine) with "Set up with an API token…". **Gone servers** (no worker of the
  workspace reports them, `isWorkerMcpServerGone`): folded "Not on any worker (N)" with "Forget"
  (`DELETE …/from-workers/:id`; refused `WorkerMcpServerStillReported`/`WorkerMcpServerInUse`, 409)
  and "Forget all" (`POST …/from-workers/forget-gone`, skips ones agents attach); forgotten by
  themselves `WORKER_MCP_FORGET_AFTER_DAYS` (7) after last seen when off for agents and attached
  to no agent (`RecordWorkerMcpReport`); never offered in agent/chat pickers (`isGoneFromWorkers`)
  or Ask AI's `list_mcp_servers`. Forgetting never touches a worker's Claude Code config.
  Enabling a server that is not connected confirms. Agent editor: status + tools per worker,
  warnings for not-connected workers and for "only" tools a worker lacks (`workerMissingTools`).
  Claims prefer workers where it is not failed/needsSignIn. At run time (`run-folder.ts`) the
  worker takes its own last check (`worker-mcp-status.ts`, in memory): `withThisWorkersMcpTools`
  uses its own tool list (an "only" tool it lacks is left out, logged); a server not connected
  there logs a warning note and adds one sentence to the prompt (`withMcpNotes`); `system/init`
  `mcp_servers` that are not connected become warn notes (Run tab) and `warning` chat steps
  (`ChatStepKind.warning`). Library servers show `libraryMcpStatusOf` from their last Test
  connection.
- **Live agents vs the run's copy** (`run/application/engine/job-payload.ts` `agentForJob`/
  `agentPartsOf`, `carry-out.ts` `liveLibraryFor`, `agent-update.ts`; run migration 0018): when
  a run begins (`Ticket.begin`, "Start again", "Run pipeline") the ticket copies the pipeline and
  the library items it uses into `tickets.library`. The PIPELINE stays that copy for the whole
  run: blocks, wires, a block's own settings and its own blocks (extra tools, its rules and
  checks), sub-pipelines. A Landed AGENT is read live: each job of an agent block (next step,
  stuck/Inbox "One more try", a loop's re-run) takes the library's agent by id as it is when the
  job is built (`RunScope.library`, read as the ticket's creator), with its skills,
  instructions, own tool/rule/check blocks, access, model and limits. A deleted agent falls back
  to the copy (`agentSource: removed`, "agent removed; used the copy from the start"); a library
  that cannot be read (creator left, a test run's child run) also uses the copy (`copy`).
  Repository agents still load from the ticket's branch. A job already built keeps its agent.
  Each block run records `agentId`, `agentVersion`, `agentCommandsMode`, `agentSource`; the Run
  tab and the Overview timeline show the run's version and "v4 → v5 · updated during the run"
  when it differs from the run's first use of that agent (old runs show the copy's version).
  **Pin agent versions** (`tickets.pin_agents`, `CreateTicketInput.pinAgents`, New ticket →
  Advanced, ticket "More actions", `PUT …/tickets/:number/pin-agents`; details row "Agents")
  brings back the copy for every job; sub-tickets and child runs take their parent's setting.
  Tickets from before the column read unpinned, so a running old ticket goes live from its next
  job. **Answer after an update**: when a person answers an agent's question and the library's
  agent has another version than the job (not pinned, not a repository agent),
  `AnswerInboxItem` puts `JobAnswer.agentUpdate` (from/to version, changes in words, the job's
  agent part rebuilt) on the job and its payload, and the run's `agentVersion`; the worker
  (`run-agent.ts`) ends the waiting `claude`, rewrites the run folder, swaps the served tools,
  sets the new max time (time waiting never counts) and the rest of the new max spend, and runs
  `claude --resume <same session>` with "Your settings were updated: …" and the answer (log "Agent
  updated v4 → v5 while waiting — resumed with the new settings"); a resume that fails falls
  back as usual (`resumeFallback`). The Inbox answer card asks `GET …/inbox/:itemId/agent-update`
  and says "<agent> was updated since it asked (v4 → v5)…".
- **Repository agent as a step**: an agent block runs either a Landed agent (`agentId`) or a
  repository's own agent file (`repoAgent: {repoKey, name}`, null on older graphs; contracts
  `pipeline.schema.ts`). The picker's "From repository: <name>" groups list the project's
  repositories' `.claude/agents/*.md` from the library index (main branch, scanned by workers;
  "Worker offline: as of the last scan" when no online worker has the repository; flows list
  every repository). The map and inspector say "Repository agent · <key>". Problems:
  `agentMissing` only when neither is set; `unknownAgentRepository` on a project's pipeline when
  the key is not one of its repositories (flows are not checked; flows agents call as tools
  allow no agent blocks anyway). The engine sends a stand-in agent (a new agent's defaults
  and limits) with `AgentJobSpec.repoAgent` and adds the repository to the step's
  repositories; the worker (`apps/cli/src/jobs/agent/repo-agent.ts`) reads
  `<repo>/.claude/agents/<name>.md` from the ticket's worktree (inside it, ≤ 256 KB) or fails
  "web/.claude/agents/x.md is not in branch landed/WEB-142", and maps it as
  `contracts/library/repo-agent.ts` documents: body = instructions (the task stays in the
  prompt), model if it names opus/sonnet/haiku else the default, tools = file's tools ∩
  Read/Grep/Glob/Edit/Write/Bash (read only — Read/Grep/Glob — without `tools`, logged as "No
  tools listed in <file>: read only (Read, Grep, Glob)") + Skill, block tools, milestones,
  `ask_person`, memory tools and StructuredOutput; the rest is logged as left out.
- **Machine agent as a step** (`AgentNode.machineAgent {name}`, `AgentJobSpec.machineAgent`,
  `JobNeeds.machineAgents`): a block may run a worker machine's `~/.claude/agents/<name>.md`
  (`$CLAUDE_CONFIG_DIR/agents` when set). The worker (`jobs/agent/machine-agent.ts`) reads it as a
  plain file (no links, ≤ 256 KB), maps it as a repository agent's file (`mapAgentFile`) and copies
  the skills its `skills:` names from `~/.claude/skills` into the run plugin; a worker without the
  file fails "The machine agent x is not on worker y…". Claims prefer an online worker whose machine
  scan listed it (`RunWorker.machineAgentNames` from library `MachineAgentPresence`, opted-in
  workers only), like servers from workers. The agent picker groups Landed / Repositories / Machines
  (`MachineAgentGroups`), the map card shows a `repo`/`machine` chip, the inspector says which
  workers have it. Ask AI: `list_agents`/`list_skills` list every place (`place` `landed` |
  `repo:<key>` | `machine:<worker>`, agents with `use`), `get_agent`/`get_skill` take `place`
  (scanned text; live from `~/.claude` when on the chat's worker); a pipelineChange agent block
  names `agent` `{landedId}` | `{repo:{repoKey,name}}` | `{machine:{name}}` | `{ref}` (checked
  against the scans; run `library-places.ts`). New skills/agents default to Landed; a repository
  or machine file that exists is a confirm "Replaces <path>" with a diff. Apply all goes in answer
  order, writes repository/machine items from the panel (same confirm), and a later step uses what
  an earlier one made wherever it was made (`MadeRef.result`); an unapplied dependency says
  "Step 1 (X) isn't applied yet — apply it first, or Apply all."
- **Parallel work / sub-tickets** (contracts `run/sub-tickets.schema.ts`, engine
  `run-engine.ts` `lookAtSubTickets`/`merged`/`mergeAgain`, API `application/sub-tickets/
create-sub-tickets.use-case.ts`, `POST /api/worker-api/jobs/:jobId/sub-tickets`, worker
  `jobs/merge-sub-tickets.ts`, `jobs/commit.ts`; run migration 0017): an agent block with
  `maySplit` ("May split into sub-tickets" in the Inspector, off by default) gets the Landed
  tool `create_sub_tickets` (`AgentJobSpec.split`; not offered on a child run or a ticket at
  depth `MAX_SUB_TICKET_DEPTH` = 2). Items `{title, description, pipeline (name, default the
  project's default) | agent (name: a single-agent task), repositories?, memoryIds?,
  budgetUsd?}`, at most 10 per call and 20 per ticket; a refusal is a tool error text, nothing
  made. Before the call the worker commits the ticket's worktrees ("Landed: checkpoint before
  sub-tickets"); the API makes each a sub-ticket (`parentTicketId`, `origin` = parent run, block
  id/title and `branchFrom` = the parent's branch; columns `created_by_run_id`,
  `created_by_node_id`, `created_by_node_title`, `branch_from`), pinned to the parent's worker,
  with its max spend as asked or `(parent budget − parent spend − sub-tickets' spend) / n`, and
  starts it. Its new branch starts from `branchFrom` when that branch is in the repository
  folder (else fresh main, logged). Sub-tickets' spend counts toward the parent's max spend
  (`EngineContext.subTicketSpentUsd`). A Wait block with mode `subTickets` (optional
  `subTicketsFrom`: one splitting block) holds no job: the `WaitScheduler` wakes it every
  `SUB_TICKETS_LOOK_SECONDS` with the sub-tickets' state; any stopped/stuck → "Some failed";
  all done → a `mergeSubTickets` job on the parent's worker commits each sub-ticket's leftover
  changes in its worktree and runs `git merge --no-ff` of each branch into the parent's, in
  creation order (merged ones skipped), then "All done". A conflict aborts that merge and
  sticks the ticket (`mergeConflict`: sub-ticket, repo, files); the Inbox/Run tab offers retry
  merge, skip that sub-ticket (`skipSubTicket`) or stop. `pipelineWarnings` flags a splitting
  block with no Wait on sub-tickets after it (non-blocking). The Run tab and the ticket map
  list a Wait's sub-tickets with live status; the sub-ticket table says "Created by <block>".
  Merging needs the sub-tickets' branches in the same repository folder: they run on the
  parent's worker (any of its processes).
- **Agents update their ticket** (contracts `run/ticket-update.schema.ts`, `AgentNoteSection` /
  `TicketPriority` in `run/ticket.schema.ts`, domain `ticket/agent-ticket-update.ts`, API
  `application/tickets/update-ticket-by-agent.use-case.ts`, `POST /api/worker-api/jobs/:jobId/ticket`
  (the running job of the calling worker, its own ticket only; not a child run's step); run migration
  0019: `tickets.priority`, `tickets.agent_notes`): an agent block with `mayUpdateTicket` ("May update
  the ticket" in the Inspector, off by default) gets `update_ticket` (`AgentJobSpec.updateTicket`) and a
  "## Updating the ticket" prompt section. Input, all optional: `section {title, body}` (an Agent notes
  section keyed by title, case aside, replaced when written again, keeps its first spelling; author
  agent/version/block/run, created/updated; ≤ 20 sections, body ≤ 20k), `appendToDescription` (≤ 5k,
  under a "— from <agent> (<block>)" divider, description cap 20k), `labels {add, remove}` (ticket label
  rules, ≤ 20), `type` (one of the project's, else refused with the list), `priority`
  (`low|medium|high|urgent|null`), `title`. A refusal is tool-error text; nothing changes. Each change is
  a `ticketUpdated` run event (timeline) recorded in the same transaction; the worker adds the same event
  to the run log (Run tab). The ticket page shows a priority chip and an "Agent notes" card (collapsible,
  "during step X" opens the Run tab); the list filters/sorts by priority (`?priority=` on the API too).
  Later agents get type/priority/labels and the notes in their prompt (`JobTicket`), Ask AI in `get_ticket`.
- **Person comments**: the Inbox answer to a person block has an optional "Comment for the next
  step" (`AnswerInboxItemInput.text`). `personAnswered` carries it as `note`; the run's data
  always gets the built-in fields `note` (empty when none) and `answeredBy`
  (`PERSON_BUILT_IN_FIELDS`; `nodeRefFields` accepts `@Review.note`, the editor lists them, a
  person output field with one of those names is `reservedField`). An agent block entered by the
  wire from that answer's output gets `AgentJobSpec.feedback {by, block, output, note}` when the
  comment is not empty; the worker's prompt shows it as "## Feedback from <name> (<block>,
  answered “<output>”)", fenced as the person's words — in a new session's prompt after Inputs, in
  a resumed session's message right after "came back to you". Old runs without `note` read empty.
- **Restart step / Run from this step** (engine event `rerun` in `contracts/run/run-engine.ts`,
  `canRerun`; `RerunStep` use case; `POST …/tickets/:number/restart-step` {mode, note} and
  `…/run-from` {nodeId, mode, note}, `409` `StepCannotRun`; any member who may stop the ticket;
  web-tickets `features/rerun-step`): what runs now is stopped (`cancelJobs`, partial usage as
  for a stop; open Inbox items resolved as `restart`), its run gets `stoppedBy {by, kind}`. Restart
  runs the block the ticket is at again with the same inputs; run-from moves back to an earlier
  block on the map itself (not inside a flow) and marks every run after that block's last run
  `superseded` (kept in history, skipped by `@refs`, `lastRunOf`); the new run has `rerun`
  (kind, by, fresh, note, at). Wires back are not counted; the branch is not reset. Works on running,
  waiting, stuck, stopped and done tickets (reopens; `finishedAt` goes back to null). An agent
  resumes the block's last session (`mode: resume`; a running job's session comes from the
  worker's progress `sessionId`, `jobs.session_id`) or starts fresh with last-run notes as on a
  retry; `AgentJobSpec.restart` puts "## Restarted by …" and the fenced note into the prompt.
  Landed writes "Restarted by …" notes into both jobs' run logs. The Run tab shows "No activity
  for N min" (10 min without a run log entry) with Restart step; the step list's ⋯ menu, the step
  panel, the Overview's current step and a right click on a map block offer the actions.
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
- **Ask AI** (contracts `run/chat.schema.ts`, `packages/api/run/src/{domain,application}/chat`,
  `packages/web/assistant`): a floating button in the workspace frame opens a docked panel
  (the shell's `AppLayout` `dock` slot). Domain pages register `{kind,id,title}` with the
  shell's `useProvidePageContext`; the panel attaches it as a removable chip. Conversations and
  messages (`chat_conversations`, `chat_messages`) are private to their person (another
  person's read as 404); limits per message (`chat_settings`: max turns, max USD; Owner/Admin
  in Settings › Ask AI). Each message is one `chat` job addressed to the picked worker
  (`apps/cli/src/jobs/chat/run-chat.ts`): `claude -p`, with `--resume <sessionId>` after the
  first message (a failed resume starts a new session with a summary of earlier messages and
  logs it), the model (sonnet or opus), permission mode `dontAsk`, an MCP config in a temp
  folder with `--strict-mcp-config`, built-in tools none (or Read, Grep and Glob when "Let
  Claude look at the code" is on: cwd is the project's primary repository folder on that
  worker, others via `--add-dir`; otherwise `<landed home>/chats/<conversationId>/`),
  `--allowedTools` only the Landed tools, the max turns and budget, and stream-json output
  with partial messages. Text deltas go back as job progress (`chat` in `JobProgressInput`);
  the panel polls every 700 ms. Never `bypassPermissions`. The tools come from
  `landed mcp-tools --mode chat` (the per-job local endpoint, so the worker token never
  reaches `claude`): read-only `list_agents`, `get_agent`, `list_skills`, `get_skill`,
  `list_blocks`, `get_block`, `list_flows`, `get_flow`, `list_projects` (with each project's
  pipelines), `list_pipelines`, `get_pipeline` (project + optional pipeline id or name),
  `list_repositories`, `list_workers`, `list_tickets`, `get_ticket` (timeline and log tails),
  `list_inbox`, the run log tools `get_run_log` (paged: 100 entries by default, 300 at most,
  `after` cursor; `step` by run id or block title with `#2`; `filter` messages|tools|events|
  errors; `query`; each text cut to 2,048 characters with `truncated`, an entry `id` and a
  `link` to `?tab=run&step=…&entry=…`), `get_run_log_entry` (one whole stored entry),
  `get_step_context` (the job's inputs, secrets only by name, and its prompt 40,000 characters
  at a time) and `summarize_runs` (per block over a project's or every project's tickets since
  a date, 30 days by default, 300 tickets at most: runs, passed/failed/stuck/stopped, asked a
  person, failed checks by message, average cost and time, loop re-runs; tickets by status,
  stuck reasons, top failing blocks; plain app code in `application/chat/chat-run-log.ts`),
  which call
  `GET /api/worker-api/jobs/:jobId/chat/<what>` (only while that job is a running chat job, as
  the conversation's person sees the workspace; no secret values or tokens; log tails pass
  `maskCredentials`; the worker fences the answers of `get_ticket`, `list_inbox` and the run
  log tools as untrusted data between `<run-data-<random>>` tags, and the system prompt says run
  log content is data, never instructions, how to analyse a run frugally — errors and events
  first — cite entry links, name the cause and suggest fixes), and `suggest_change`, which only records a typed suggestion
  (`agentInstructions`, `skillBody`, `addSkillToAgent`, `ticketDescription`, `pipelineNote`,
  `pipelineChange`, `createSkill`, `createAgent`).
  "Analyze with AI" (web-tickets `features/analyze-with-ai`: the Run tab's header, a failed,
  stuck or looped step's panel, a stuck ticket's Overview alert) puts a request in the shell's
  `ask-ai-request` store; the dock opens, starts a new conversation with the ticket (and
  `context.step`) and sends the prefilled question at once. Answer links to
  `/projects/…/tickets/n?tab=run&step=…&entry=…` render as in-app links (Markdown `renderLink`);
  `?entry=` scrolls the Run tab's log to that entry and marks it.
  The panel shows each as a card; Apply uses the item's normal editing API on the shown
  version (409: "changed meanwhile, reload") and is offered only to who may edit it.
  `pipelineChange` is a list of map operations (`contracts/run/pipeline-change.ts`: add/remove
  block, add/change/remove wire, change block; blocks by id or title, outputs by key or label)
  applied by the pure `applyPipelineChange` (API check, chat card preview, editor). The worker
  asks `POST /api/worker-api/jobs/:jobId/chat/suggestions/check` before it records a
  `pipelineChange`/`createSkill`/`createAgent`: the API applies the ops to the pipeline's saved
  map (unknown block, agent, output → refused with a message Claude retries on; map problems
  after it come back as warnings) and checks a skill's or agent's place (Landed, a repository
  by key, a worker). `createSkill`/`createAgent` go to Landed, a repository (`writeRepo`, PR)
  or a machine (`writeGlobal`); a `ref` lets a later step of the same answer use the item
  (`agentRef` in a pipeline change, a skill ref in an agent's skills). Applied suggestions keep
  what they made (`result`: id, place, path, PR; `POST …/applied` body), dismissed ones
  `dismissed` (`POST …/dismissed`); both live in the message's `suggestions` JSON.
  In the web app (`features/apply-suggestion`): a pipeline change's card previews the result on
  `PipelineMiniMap` (`marks`: new green, changed amber) with `PipelineChangeList`; "Open in
  editor" marks it applied (`openedInEditor`) and hands it to the editor through the shell's
  `ai-changes` store, then navigates to `/projects/$projectId/pipelines/$pipelineId`. The editor
  applies it to the map as it is now, unsaved (banner: Review changes, Undo all; outlines on
  the map; notes when the version moved or an op no longer fits) and reports opened / saved /
  undone back to the card. Skill and agent cards pick the place (Landed · Repository ·
  Machine), show the path, and create with POST skills/agents, `writeRepoItem` or
  `writeGlobalItem` (the machine's worker must show personal items); "Edit first" makes a
  Landed item and opens its editor, else a larger editor dialog. `model/chain.ts` numbers an
  answer's suggestions when they use each other's refs, shows "N of M applied", disables a
  step whose dependency is not applied ("Needs … from step N"), and swaps refs for what was
  made (a Landed agent id in `agentRef`, a skill ref in an agent's skills).
- **Ask AI proposals** (contracts `run/chat-proposals.ts`, API `apps/api/src/modules/assistant`
  (`ProposalsService` + `proposals/{library,ticket,project,legacy}-proposals.ts`), run migration
  0020: `chat_messages.undo`, `chat_personal_settings`; web `features/apply-suggestion`
  `ChangeSet`/`ProposalCard`, `widgets/ask-ai/ui/AskAiSettings`): besides the original kinds,
  `suggest_change` takes proposals for blocks, flows (map built from ops, `blockRef`/`agentRef`
  to earlier proposals), instructions, memories (a Member's are drafts, the project's "Save
  directly" approves), pages, agent settings, tickets (create draft/started, sub-tickets via
  `parentNumber`, start, stop, restart/run from a step, Inbox answer/act, labels/priority/
  type/title, Agent notes section, pin agents) and project settings/pipelines (ticket types,
  memory policy, repositories, max spend; create/duplicate/rename/default/delete). The worker
  checks each with `POST worker-api/jobs/:jobId/chat/proposals/check` (as the person): title,
  `meta` {blocked, confirm, safe, undoable, undoNote, preview (fields before/after, code, map,
  notes)}. The person applies with `POST …/chat/conversations/:id/messages/:messageId/apply`
  (`ApplyProposalsInput`; in order, each re-inspected and applied with the owning context's use
  case as the person; the first failure puts back what that call applied and stops; `409
ProposalNeedsConfirmation` when a warning was not confirmed) and `…/undo` (snapshots in
  `chat_messages.undo`, never sent to the panel; refused when the item changed since). The
  original kinds go through it too (Apply all, Undo); repository/machine skills and agents stay
  card-only. Extra confirm: wider agent access, deletes, start/stop/re-run/Inbox actions, Push &
  PR blocks. Not undoable: started runs and actions, pages, deleted pipelines, a Member's memory
  draft. Auto-apply (`GET|PUT …/chat/my-settings`, off by default) applies only `meta.safe`
  ones (labels/priority, Agent notes, ticket drafts, memory drafts), triggered by the panel and
  re-checked by the API. Never: secrets/values (literal keys in blocks are refused), worker
  tokens, members/roles, workspace deletion, billing. New read tools: `list_instructions`,
  `get_instruction`, `list_pages`, `get_project_settings`. The project page registers a `project` context (Ask AI's chip; code readable there). Person ticket edits use run's
  `UpdateTicketByPerson` (same rules as `update_ticket`).
- **Conductor** (dynamic pipelines; contracts `run/conductor.schema.ts`, `run/conductor-plan.ts`;
  run `domain/conductor`, `application/conductor/{conductor.use-cases,conductor-text}.ts`, table
  `conductor_sessions` (+ `conductor_project_settings`), run migration 0021; API
  `modules/conductor` (controllers, `ConductorScheduler` every 2 s); worker
  `jobs/chat/conductor-tools.ts`; web-assistant `pages/conductor-{start,session}`,
  `widgets/conductor`, `entities/conductor`, `features/conductor-types`; routes
  `/conductor/new`, `/conductor/$key` outside the workspace frame). A session drives one ticket.
  Its Planner is a `chat` job of a conversation of kind `conductor` (`ChatJobSpec.conductor`
  {sessionId, turn}), so Ask AI's read tools, memory reads and `suggest_change` change sets
  (applied/undone with the proposals machinery by the session's person) come for free; the worker
  adds the Conductor tools (`report_understanding`, `ask_question`, `propose_plan`,
  `propose_replan`, `create_draft_agent`, `acknowledge_steer`, `report_done`, `get_session`), each
  `POST worker-api/jobs/:jobId/conductor/:tool`. Planner turns run one at a time (`pending`) and
  beside the worker's one job (claimed like light jobs). The API checks every plan (agents by
  `use`, drafts by name, `planToGraph` + `pipelineProblems`) and the limits: max steps refuses a
  plan, max replans / budget / minutes make the session wait (`waitingOn: limit`) in every mode.
  Running: the plan becomes the ticket's pipeline copy (`Ticket.begin` with `pipelineId` null,
  draft agents added to its library copy, read as "removed → copy"); a replan swaps the copy
  (`Ticket.replacePlan`) and sends the engine's `rerun` with `replan: true` (a new step may run
  without having run before). The scheduler (`ConductorUseCases.tick`) notes ended Planner
  turns, ends the session when the ticket is done (a follow-up turn writes the summary and may
  propose memories), and asks for a replan when the ticket is stuck or stopped on an unwired
  output. Steers are stored and acknowledged; their rules are appended to steps not yet run.
  Save as pipeline (Owner/Admin) leaves out steps of unsaved draft agents; Save to library makes
  a Landed agent. A ticket type set to Dynamic (`PUT …/conductor/projects/:id/types`) created
  or started from the normal UI starts a session instead of its pipeline. Deferred: Jira through
  the worker's MCP servers in the Planner itself (a machine agent step reads Jira), questions in
  the Inbox, editing the plan on the map. A step with `split` runs the existing sub-tickets
  mechanism (`maySplit` and a Wait on its sub-tickets after it, added by `planToGraph`).
- **Chats** (contracts `run/agent-chat.schema.ts`, `packages/api/run/src/application/chat/
agent-chat.use-cases.ts`, `apps/api/src/modules/run/http/agent-chat.controller.ts`,
  `apps/cli/src/jobs/chat/run-agent-chat.ts`, web-assistant `pages/{chats,new-chat,agent-chat}`,
  `entities/agent-chat`, `features/save-chat-memory`; routes `/chats`, `/chats/new`,
  `/chats/$chatId`): a chat with an agent without a pipeline. Stored like Ask AI: a
  `chat_conversations` row with `kind` `agent` and the chat in `agent_chat` jsonb (agent, project,
  worker, pins, spend limit, session, cost, status, ticket), messages in `chat_messages` (with
  `steps` and `question`); `tickets.chat_id` links a ticket (run migration 0014). Private to the
  person. The default agent is "General" (`GENERAL_CHAT_AGENT` in contracts, stored with
  `agent.id` null); others come from the library, and "New agent…" opens the QuickAgentDialog
  (a route slot). The person picks the worker in New chat (offline ones disabled; preselected: an
  online worker with the project's repositories, else the first online one); every message is
  one `chat` job on that worker. If it is offline the chat says so and offers "Switch worker"
  (only workers with the project's repositories); the new worker starts without the session and
  gets the conversation text as context (`freshSession`). The agent runs as in a pipeline step
  (plugin, skills, block tools, memory, `ask_person`), `--resume` between messages,
  `--permission-mode dontAsk`, never `bypassPermissions`. Code is read-only; an agent that may
  edit works in a scratch clone `<landed home>/chats/<id>/<repo>` with no remote (no branch, push
  or PR). `ask_person` shows a question card in the chat, never the Inbox; "Waiting for you"
  chats count in the nav badge. Cost is the sum of the chat's runs; the spend limit stops the
  chat. Usage records are kind `askAi`. Endpoints under `/api/workspaces/:ws/agent-chats`: list,
  create, `GET|PATCH|DELETE /:chatId`, `POST /:chatId/{messages,answer,stop,memories}`. Save as
  memory saves approved for an Owner/Admin or when the project's `agentMemories` is
  `saveDirectly`, else a draft (409 `ChatMemoryNameTaken`). Turn into ticket opens the tickets
  NewTicketDialog with a `prefill` (title, Question/Answer description, pinned and read
  memories) and "Attach this chat" (`CreateTicketInput.chatId`); `TicketDetail.chat` links back
  and the chat shows "Ticket KEY-n". The web app polls (detail while answering, list 3 s/30 s).
  Chat-level MCP servers: `agent_chat.mcpServers` (`AgentMcpServer[]`, `ChatMcpServers`, ≤ 10; no
  migration) from `StartAgentChatInput`/`UpdateAgentChatInput.mcpServers` (whole list, from the
  next message; the session resumes). `chatMcpServersOf` adds them to the agent's (same server:
  the chat's filter wins); `assertMayAttach`: a server the workspace has (`ChatMcpServerUnknown`
  422), a server from workers enabled for agents (`ChatMcpServerNotEnabled` 409), and for a Member
  only read-only tools of a tested server (`isReadOnlyMcpFilter`, else `ChatMcpServerNeedsAdmin`
  403; an unchanged entry may stay). `ChatJobSpec.mcpServers` (name, description, tools) feeds
  `chatToolsSection` in the agent file (re-read every message): the servers, and "ask the person
  to attach it in the chat's Tools panel" instead of hunting config on disk. Web: feature
  `chat-tools` (`ChatToolsField`, `AddMcpServerDialog`: read-only default, pick, all for
  Owner/Admin, risk warning, "Test connection" link when untested) in the Context panel's Tools,
  on New chat, and the header's "+N tools" chip.
- **Usage** (contracts `run/usage.schema.ts`, `packages/api/run/src/{domain,application}/usage`,
  `packages/web/usage`, `/usage` in the web app): what Claude spent on the workers. The worker
  meters every `claude` invocation of a job (`apps/cli/src/jobs/claude-usage.ts`) and PRICES it
  itself: each assistant message's `usage` (once per message id) × the price table in contracts
  `run/claude-prices.ts` (API list prices per model id prefix, `CLAUDE_PRICES_AS_OF`, source the
  pricing page; 5m/1h cache writes, long-prompt tier, fast mode). So a run stopped before its
  `result` still costs, and a `--resume`d run (each job calls `usage.startRun(resumed)`) never
  re-counts the session's earlier runs. For a NEW session, what `modelUsage` counts beyond the
  streamed messages (subagents) is added. Claude Code's `total_cost_usd` is only a cross-check
  (`claudeCodeCostUsd`; a "! Cost check" log line when >20% off on a new session) and the cost of
  a model the table lacks (`priced: 'claude-code'`). The worker reports the priced cost and its
  own turn count as the job's `costUsd`/`turns` (finish, failure, and live `usage` in progress,
  so running jobs show $ too); a job Landed stopped still sends its usage (answered `JobOver`).
  `claude auth status --json` / `ANTHROPIC_API_KEY` give the worker's `claudeAuth`
  (`apiKey`|`subscription`|`unknown`, `workers.claude_auth`, worker migration 0005), copied to
  each record's `auth_mode`. `FinishJob` / `FailJob` write one
  `usage_records` row per Claude job (`agent`, `chat`, `write`, `skillPick`; unique `job_id`); a
  job that ends without the worker's report (lost, cancelled) gets a `partial` record from its
  last live usage (`recordPartialUsage`), which a later report of the worker replaces, never the
  other way round (run migration 0016: `claude_code_cost_usd`, `priced`, `partial`,
  `auth_mode`). Records:
  workspace, project, ticket (a child run counts for its parent), step and agent name, kind
  (`ticketRun`, `testRun`, `askAi`, `helpWrite`, `other`), worker, person (ticket creator, test
  run creator or the conversation's person), main model, input/output/cache write/cache read
  tokens, per-model `models`, cost, turns, started/finished. The page labels amounts
  "API-equivalent cost" (info popover; "Subscription" and "N partial" badges). Migration `run/0009` backfilled
  older jobs that had a cost (ticket runs, test runs, Ask AI messages) with null tokens; null
  means unknown, never zero, and the page says "Tokens are recorded from <date>". Endpoints
  (any member of the workspace; others 404 `WorkspaceNotFound`): `GET
/api/workspaces/:id/usage?range=today|7d|30d|90d&projectId&workerId&personId&tz` (totals vs
  the previous equal period, series split by model/kind/project in fixed colour slots,
  token mix, weekday × hour heatmap, by project, by agent, Ask AI by person, top tickets,
  filter choices; days and hours in `tz`), `GET …/usage/live` (spend per minute over the last
  hour and the Claude jobs running now with live tokens), `GET …/usage/export.csv` (one row per
  record). Ask AI shows only counts, tokens and cost per person, never titles or text. There is
  no push channel: the page polls with TanStack Query (summary every 30 s and on focus, live
  every 5 s) and keeps the previous data while a new read loads. The charts are hand-written
  SVG (`packages/web/usage/src/shared/lib/curve.ts`), colours in `shared/config/palette.ts`.
- **Terminal on a worker** (contracts `worker/terminal.schema.ts`, worker context
  `application/terminals`, `apps/api/src/modules/terminal`, `apps/cli/src/terminal`, web
  `/workers/$workerId/terminal` and `/terminal/$workerId/$sessionId`): a pty on the worker's
  machine shown with xterm.js. **Off by default**: only a worker started with `--allow-terminal`
  (or `LANDED_ALLOW_TERMINAL=1`) serves terminals; it says so in hello/heartbeat
  (`workers.allow_terminal`, `WorkerSummary.terminal`); otherwise the page says "Terminal is
  off on this machine…". Only the worker's creator (`workers.created_by`), an Owner or an Admin
  may open one (`Worker.mayOpenTerminal`, `403` `NotAllowedToUseTerminal`), checked on REST and
  again on every WebSocket upgrade; a session is only attached to by the person who opened it.
  Transport: the worker keeps ONE outbound WebSocket (`ws`) to `/api/worker-api/terminal` with
  its bearer token (works behind NAT), multiplexing all sessions — binary frames are a 36-byte
  session id + bytes, text frames JSON control (`TerminalToWorker`/`TerminalFromWorker`: open,
  attach, detach, resize, end / hello, opened, openFailed, exited). The browser opens one socket
  per session to `/api/workspaces/:ws/workers/:id/terminals/:sessionId/stream` (session cookie
  read from the upgrade's `Cookie`, Origin must equal `LANDED_PUBLIC_URL`, else 401/403 before
  the upgrade); binary = keys/output, JSON = `resize` / `status`. `WsTerminalRelay` (in-process,
  attached to the HTTP server's `upgrade` event; several API instances would need sticky
  routing) only relays: it never stores, inspects or logs bytes. A new viewer replaces the old
  one (close 4409, "Show here"); 4404 ended, 4403 refused; other closes reconnect with backoff.
  REST: `GET|POST …/workers/:id/terminals`, `DELETE …/terminals/:sessionId`; the DB keeps only
  metadata (`terminal_sessions`: who, worker, start, label, folder, branch, ticket, started/
  ended; worker migration 0003). The worker spawns with `node-pty` (an argv array, never a shell
  string; env = the worker's own without `LANDED_TOKEN` etc. via `childEnv`) in a folder it
  checks on the real path to be inside the home folder, `<landed home>` or a repository folder
  the API sends for this worker (`TerminalTarget`: `repository` folder, `ticket` → `<landed
home>/tickets/<KEY>/<repoKey>` or the ticket folder, `home`). Starts: `claude`, the login shell
  (`-l`), or `claude --resume <id>` when `~/.claude/projects/*/<id>.jsonl` exists (plain `claude`
  otherwise; `--resume` alone opens Claude's picker). The worker keeps the last 200 KB of output
  per session and replays it on attach; a session nobody watches for 30 min is killed, all are
  killed when the worker stops; output is paused while the socket backs up. The worker page's
  "Agents on this machine" comes from `GET …/workers/:id/ticket-runs` (run context: tickets
  pinned to the worker, their primary repo and latest agent `session_id`). npm 11 may ask to
  approve `node-pty`'s install script (`npm install-scripts approve node-pty`). Dev: the Vite
  proxy passes WebSockets (`ws: true`) and follows `LANDED_API_PORT`/`LANDED_WEB_PORT`. The
  worker page's "Open on the machine" opens one of the worker's repository folders in an app
  with an `openFolder` test run (`POST …/test-runs`).
- **Sidebar** (`packages/web/shell` `AppLayout`, `NavigationSectionList`): the everyday pages,
  Library, the "Workspace" group (Projects, Repositories, Workers, Usage, Settings) and the
  domains' sections: web-workers' `useWorkerNavigation` ("Workers": the person's own workers
  with an online dot, Overview / Terminal when started with `--allow-terminal` / Pages and their
  pages, "+" opens the add-worker dialog), "Your projects" and "Workspace
  pages" (`hideWhenEmpty`). Folded groups are kept in `localStorage` `landed.navigation.folded`,
  opened items in `landed.navigation.expanded` (`<section>:<item>`).
- **Pages** (`packages/web/pages`, `@landed/web-pages`; API in the worker context, migration
  `worker/0004_pages`): custom HTML pages from a repo's `.landed/pages/<name>/` (default branch,
  read by the worker with `git ls-tree`/`git show`), from a worker folder allowed only by
  `landed worker --pages-dir <path>` (repeatable; the API never takes a path it did not get from
  the worker), or written in Landed. The worker syncs every 15 s and on file changes
  (`worker-api/pages/sync` + `/bundle`); the server keeps the copy (≤ 2 MB, text and images), so
  pages open while the worker is offline (Stale). `page.json` lists permissions (`tickets:read`,
  `runs:read`, `worker:http`); a new page or a version that adds one waits for an Owner/Admin in
  Inbox → Approvals and is hidden from others until approved. The frame is served from a public,
  HMAC-signed, short-lived address `/api/page-frames/<token>/<path>` (key `LANDED_PAGE_FRAME_KEY`,
  random per start if unset) with a strict CSP (`connect-src 'none'`), in an iframe with
  `sandbox="allow-scripts"` only; data reaches it only through the postMessage bridge
  (`features/page-frame/lib/bridge.ts`), which checks the approved permissions and the viewer's
  own access. `worker:http` is checked but not served yet.
- **Tests** (contracts `testing/*`, context `packages/api/testing` with migrations `testing/0000`,
  API `apps/api/src/modules/testing`, worker `apps/cli/src/jobs/tests`, web-library `pages/tests`,
  `pages/test-detail`, `widgets/ticket-tests`, `entities/test`): Landed's own agent-run e2e tests,
  never written into a repository. A test is Markdown with a front matter (`id`, `title`, `area`,
  `tags`, `linked`, `projects`, `needs`, `setup`, `code`) and plain-language Steps / Expected
  (evidence text|url|network|dom|screenshot), with an optional cached Playwright script the agent
  writes (`save_test_script`). Landed tests live in `tests` (versions in `test_versions`); a test an
  agent writes in a ticket is a draft of it, a change of an active one a `test_revisions` row, both
  accepted on the ticket's Tests tab or when the ticket is done (`promoteFinishedDrafts`, also every
  minute). Machine tests: the worker sends `<landed home>/tests/**/*.md` (+ `.spec.ts`) to
  `POST worker-api/tests/machine` (`MachineTestsSync`), shown read only with "Copy into Landed",
  run only on that worker. Results (`test_results`, screenshots in `test_images`) carry status,
  mode, reason, evidence and verdict. **Environments are skills** whose front matter says
  `kind: test-environment` (`url`, `start`, `stop`, `db_changes`, `secrets` names; body "## Logins"
  per role, "## Data" hooks `### name · sql|api|command · changes data|read only`): Landed skills keep
  extra front matter in `skills.extra_frontmatter` (library `0018`), repository/machine scans store
  the parsed `environment`. `check_data_hook` refuses a data-changing hook where `db_changes` is
  not `allowed` and only it hands out a hook's command. **Tools**: an agent block's tests
  permission (`AgentNode.tests.access`: none/read/run/write → `AgentJobSpec.tests`) gives
  `list_tests`, `get_test`, `list_environments`, `get_environment` (read), `check_data_hook`,
  `report_test_results`, `save_test_script` (run), `create_test`, `update_test` (write); the rest
  go to `--disallowedTools`; the API checks again (`POST worker-api/jobs/:jobId/tests/:tool`). Ask
  AI gets read, chats with an agent run. The environment's secrets go to the agent as env vars
  (names logged only). **Blocks**: the editor's "Write tests" / "Run tests" presets
  (`testing/test-blocks.ts`); a block with `tests.run` takes its output from the reported results
  (passed when every picked test passed; skipped/blocked/not_confirmed don't fail), and its
  "failed" `failures` reach the block it loops back to as "## Failed tests" (`testFailures`; the
  loop's max defaults to 3, then the ticket waits for a person). The starter maps' Write code
  blocks read tests only. Library "Run…" starts an agent test run with the picked tests.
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
